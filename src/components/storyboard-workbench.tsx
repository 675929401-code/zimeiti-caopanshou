"use client";
import { StoryboardLoading } from "@/components/storyboard-loading";
import { readStoryboardCash, storyboardWalletReceipts } from "@/lib/storyboard-wallet-receipts";
import { observeModelDirectory } from "@/lib/workspace-updates";
import { ModelEmpty, ModelFavoriteFilter, ModelSearch, ModelStar, useModelFavorites } from "./model-favorites";
import { StoryboardInspector, type StoryboardPicker } from "./storyboard-inspector";
import { continuityPrompt, planShot, runShotBatch, sourceStillCurrent, storyboardCastIssue, type ShotContinuity, type ShotSource } from "@/lib/storyboard-smart-continuity";
import { resolveAiVideoInputAspectRatio } from "@/lib/ai-video-page-capabilities";
import { readVideoDurationBehavior, type VideoDurationBehavior } from "@/lib/video-duration-behavior";
import { VideoDurationBehaviorNotice, videoDurationNoticeText } from "@/components/video-duration-behavior-notice";
import { resolveStoryboardExecutionMode, storyboardChainFingerprint, StoryboardChainRequestSchema, storyboardChainInputFingerprint, type StoryboardExecutionMode, type StoryboardChainRequest, type StoryboardChainAnchorConfirmation } from "@/lib/storyboard-chain-contract";
import { storyboardChainReferences, storyboardChainContext, storyboardChainSnapshotMatches, storyboardChainManualReferences, storyboardChainPlanFingerprint, runStoryboardChainQueue } from "@/lib/storyboard-chain-controller";

import { adoptInitialStoryboardReferences } from "@/lib/storyboard-initial-reference-adoption";
import { adoptFirstStoryboardReference } from "@/lib/storyboard-first-reference-adoption";
import { storyboardImageFailurePresentation } from "@/lib/storyboard-image-failure-presentation";
import { videoModelInputHint } from "@/lib/video-model-selection-state";
import { updateVideoConfirmationMap, videoWaitNotice } from "@/lib/video-task-progress";
import { publicVideoModelCompatibilityCode } from "@/lib/video-model-public-status";
import { buildStoryboardThreeViewPrompt, storyboardFirstThreeViewInput } from "@/lib/storyboard-visual-asset-three-view";
import { prepareStoryboardVideo } from "@/lib/storyboard-video-preparation";
import { channelPauseMessage, confirmedVideoCharge, hasVideoAcceptance, nextChannelPause, videoStatusOutcome, planIndependentVideos, StoryboardVideoBatch, videoPaymentLabel, type ChannelPause } from "@/lib/storyboard-video-batch";
import { acquireStoryboardDispatch } from "@/lib/storyboard-dispatch-lock";
import { STORYBOARD_WORKSPACE_HEADER, STORYBOARD_WORKSPACE_SURFACE } from "@/lib/storyboard-workspace-access";
import { resolveStoryboardVideoSameKeyRetryAttempt } from "@/lib/storyboard-video-retry";
import { storyboardProjectAutosaveFingerprint, STORYBOARD_AUTOSAVE_MIN_INTERVAL_MS, STORYBOARD_MONITOR_CHECKPOINT_MS } from "@/lib/storyboard-project-autosave";
import { removeStoryboardReference } from "@/lib/storyboard-reference-removal";
import { resolveStoryboardReferenceImageSettings } from "@/lib/storyboard-reference-image-settings";
import { markVisualAssetMediaStale, visualAssetReferenceContentChanged } from "@/lib/storyboard-visual-asset-media-state";
import { storyboardAgentImportProjectId } from "@/lib/storyboard-agent-import-target";
import { highEnergyShotReview } from "@/lib/high-energy-shot-review";
import modelRailRestoration from "./storyboard-model-rail-restoration.module.css";

import { describeReferenceUpload, readReferenceUploadPending, resolveReferenceUpload, writeReferenceUploadPending, type ReferenceUploadPending } from "@/lib/storyboard-reference-upload";

import {
  ClipboardCopy,
  ClipboardPaste,
  Download,
  Eye,
  Film,
  History,
  ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Square,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TicketedVideo, MediaLightbox, type PreviewMedia } from "@/components/storyboard-media-preview";
import { StoryboardFrameImage } from "@/components/storyboard-frame-image";
import { readShotFile } from "@/lib/storyboard-history-media";
import { fetchStoryboardJson, openStoryboardStream, STORYBOARD_VIDEO_SUBMIT_DEADLINE_MS } from "@/lib/storyboard-request-deadline";
import { saveFailure, saveStoryboardVideoAs } from "@/lib/storyboard-video-save";
import { VideoLocalAutoCache } from "@/lib/video-local-auto-cache";
import { useRouter, useSearchParams } from "next/navigation";
import "@/app/storyboard-workbench/visual-assets/visual-assets-page.css";
import { GeneratedImageReferenceSchema, generatedImageReferenceUri, generatedImagePreviewUrl, type GeneratedImageReference } from "@/lib/generated-image-reference";
import { useApp } from "@/contexts/app-context";
import { resolveWorkbenchIdentity, workbenchUserStorageKey, type WorkbenchIdentity } from "@/lib/workbench-user-storage";
import { stageStoryboardVideoWorkflowDraft } from "@/lib/video-workflow-draft";
import { NavButton, SubPageHeader } from "@/components/sub-page-header";
import { FeedbackEntry } from "@/components/member-feedback-composer";
import { StoryboardEditorViewport } from "./storyboard-editor-viewport";
import { StoryboardVisualAssetsDrawer, type DrawerVisualAsset, type DrawerVisualAssetMutation, type DrawerVisualAssetInput, type ImportReferenceImage } from "@/components/storyboard-visual-assets-drawer";
import type { StoryboardPresetPublic } from "@/lib/storyboard-preset-assets";
import { rememberStoryboardBoardBlob, readStoryboardBoardBlob, type StoryboardBoardBlob, saveStoryboardBoardOriginal, isOwnedStoryboardBoard, needsStoryboardBoardExport, rollbackStoryboardBoardBinding } from "@/lib/storyboard-board-export";
import { saveStoryboardVisualAssetCandidates } from "@/lib/storyboard-visual-asset-library";
import type { ImagePresetReference } from "@/lib/image-generation-request";
import { refreshStoryboardVisualAssetReferences } from "@/lib/storyboard-visual-asset-submission";
import { buildVisualAssetPrompt } from "@/lib/storyboard-visual-asset-prompt";
import { isReferenceSessionId, readReferenceSessionId, writeReferenceSessionId, readReferenceWorkspace, saveReferenceWorkspace, type ReferenceWorkspace } from "@/lib/storyboard-reference-workspace";
import { imageDeliveryRecoveryRequest, type ImageDeliveryRecoveryStatus } from "@/lib/image-workbench-recovery";
import { assetAttemptWasNotAccepted, readStoryboardAssetAttempts, writeStoryboardAssetAttempts, type StoryboardAssetAttempt } from "@/lib/storyboard-asset-attempt";
import { ModelBadge } from "@/components/model-badge";
import { resolveModelBrand } from "@/lib/model-brand";
import { getImageModelCapabilities, IMAGE_RESOLUTION_ORDER, type ImageModelIdentity } from "@/lib/image-model-capabilities";
import { imageDimensionsMatchAspectRatio } from "@/lib/image-output-contract";
import { readStoryboardProtectedPreview, StoryboardImagePreviewError } from "@/lib/storyboard-image-preview";
import { isCompletedProviderImageReceipt, isUnavailableCompletedStoryboardImage, storyboardImageUnavailablePatch, storyboardImageUnavailablePresentation, type StoryboardImageMediaState } from "@/lib/storyboard-image-result-state";
import { parsePublicImageResolutionPrices, resolveImageResolutionPrice } from "@/lib/image-resolution-pricing";
import { normalizeStoryboardVideoInputs, isStoryboardImageWorkflow, type StoryboardVideoInputs } from "@/lib/storyboard-video-inputs";
import { videoTaskPercent } from "@/lib/video-task-progress";
import { storyboardTimings } from "@/lib/storyboard-wait";
import { StoryboardWait } from "./storyboard-wait";
import { resolveStoryboardAutomaticVideoInputs, storyboardAutomaticVideoProductionFingerprint, storyboardAutomaticVideoProductionBlocker } from "@/lib/storyboard-automatic-video-inputs";
import {
  buildClientRequestFingerprint,
  clearBrowserClientAttempt,
  resolveBrowserClientAttempt,
} from "@/lib/browser-client-attempt";
import type { AutodlH3LifecycleView } from "@/lib/autodl-h3-lifecycle-view";
import { SseEventStreamDecoder } from "@/lib/sse-stream-decoder";
import { createStoryboardPersistenceSnapshot } from "@/lib/storyboard-local-persistence";
import { createImportedStoryboardVisualAssetWorkspace, normalizeStoryboardVisualAssetWorkspace, storyboardReferenceImageSettings, type StoryboardReferenceImageSettings, type StoryboardVisualAssetWorkspace, type StoryboardVisualAssetDraft } from "@/lib/storyboard-visual-asset-workspace";
import { projectGeneratedImageClientReceipt, resolveGeneratedImageClientDelivery } from "@/lib/generated-image-client-delivery";
import { ImageDownloadOperations, readImageDownloadBlob, imageDownloadFilename } from "@/lib/generated-image-download";
import { MEDIA_CANCEL_DEADLINE_MS, providerMediaUrl, readMediaStreamWithDeadline } from "@/lib/generated-media-delivery";
import { listUnsubmittedRuns, readUnsubmittedRun, removeUnsubmittedRun, stashUnsubmittedRun, type LocalRunChoice } from "@/lib/storyboard-unsaved-runs";
import { storyboardRecoveryStorageKey, readStoryboardRecovery, readStoryboardRecoveryConflicts, clearStoryboardWorkspaceRecovery, writeStoryboardRecovery, storyboardRecoveryContentFingerprint, inspectStoryboardRecoveryEdits, preserveStoryboardRecoveryConflict } from "@/lib/storyboard-workspace-recovery";
import { useStoryboardProjects } from "@/hooks/use-storyboard-projects";
import { useUnsavedWorkWarning } from "@/hooks/use-unsaved-work-warning";
import { orderVideoOffers, storyboardOfferTitle } from "@/lib/video-offer-order";
import { storyboardClipTiming } from "@/lib/storyboard-clip-timing";
import { StoryboardDurationPicker } from "./storyboard-duration-picker";
import { readStoryboardPreferences, writeStoryboardPreferences } from "@/lib/storyboard-preferences";
import type { StoryboardAgentOutputSegment } from "@/lib/storyboard-agent-output";
import {
  StoryboardWardrobePlanSchema,
  type StoryboardBottomPanelRole,
  type StoryboardQualityCheck,
  type StoryboardVisualAssetPlan,
  type StoryboardVisualAssetRef,
  type StoryboardWardrobePlan,
  type StoryboardWardrobeChangeEvent,
} from "@/lib/storyboard-workbench";
import { StoryboardAssetSelection } from "@/components/storyboard-asset-selection";
import { changeProjectDefaults, chooseCustomAssets, prepareSelectedCardSourceUpdate, rebindSelectedCard, requestedVisualAssetIds, requestedVisualAssetPlan, rollbackSelectionTransaction, visualAssetBindingSummary, mutateVisualAssetSlot, affectedVisualAssetCards } from "@/lib/storyboard-visual-asset-selection";
import { migrateSavedVisualAssetSource, selectedVisualAssetCandidate, bindVisualAssetPlan, removeVisualAssetBindings, suspendVisualAssetBindings, activeStoryboardVisualAssetRefs, rollbackVisualAssetMode, unresolvedVisualAssetBindingIds, type VisualAssetUrl } from "@/lib/storyboard-visual-asset-binding";
import { VIDEO_HISTORY_SETTLED_BILLING_STATES } from "@/lib/video-history-policy";
import {
  GENERAL_SCRIPT_HANDOFF_RECEIPT_STORAGE_KEY,
  GENERAL_SCRIPT_HANDOFF_STORAGE_KEY,
  parseGeneralScriptStoryboardHandoff,
  type GeneralScriptHandoffErrorCode,
  type ParsedGeneralScriptStoryboardHandoff,
} from "@/lib/short-drama/general-script-storyboard-bridge";
import {
  readAgentWorkbenchHandoff,
  readAgentWorkbenchHandoffAcrossTabs,
  acknowledgeAgentWorkbenchHandoffAcrossTabs,
  type AgentWorkbenchHandoffEnvelope,
} from "@/lib/agent-workbench-handoff";
import {
  parseStoryboardCanvasImport,
  type StoryboardCanvasImportPlan,
} from "@/lib/storyboard-canvas-bridge";
import { buildStoryboardDirectorExecution, compileStoryboardDirectorVideoPrompt, type StoryboardDirectorExecution } from "@/lib/storyboard-director-execution";
import { collectStoryboardDirectorReferenceBindings } from "@/lib/storyboard-director-reference-verification";
import { storyboardProductionPlanFingerprint, storyboardProductionAssetFingerprint, storyboardProductionImageFingerprint, storyboardProductionImageInputMatch, storyboardProductionQuote, runStoryboardProductionQueue } from "@/lib/storyboard-continuous-production";
import { buildStoryboardDirectorResumeCard, StoryboardDirectorIntakeStateSchema, type StoryboardDirectorIntakeState } from "@/lib/storyboard-director-resume";
import { hasDirectorSelectedImage, confirmStoryboardDirectorAsset, hasStoryboardDirectorAssetConfirmation, pruneStoryboardDirectorAssetConfirmations, storyboardDirectorCandidateMatchesDraft } from "@/lib/storyboard-director-asset-confirmation";
import {
  resolveStoryboardVideoResolution,
  resolveStoryboardVideoSelection,
  storyboardVideoModelSelectionIssue,
  storyboardDurationSummary,
  storyboardDurationChoices,
  storyboardSelectionLabel,
  needsStoryboardVideoSubmission, storyboardVideoFitsFilter, type StoryboardVideoFilter,
  resolveStoryboardInitialVideoModelId,
  storyboardVideoErrorMessage,
  storyboardTaskCanCancel,
  storyboardTaskCanRequestTermination,
} from "@/lib/storyboard-video-model-selection";
import {
  coerceVideoTargetDuration,
  getVideoDurationCapabilities,
  getVideoBillingUnit,
  readVideoTokenPublicPricing,
  resolveVideoTokenBillingConsent,
  videoTokenBudgetTotal,
  videoTokenRateLabel,
  type VideoTokenBillingRequest,
  type VideoTokenPublicPricing,
  getVideoResolutionCapabilities,
  getVideoTargetDurationOptions,
  resolveVideoCharge,
  videoChargeInMinorUnits,
} from "@/lib/video-model-capabilities";
import { compactPublicVideoModelName } from "@/lib/video-history-presentation";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { historyTargets, sameHistoryTargets, shotNarration, type HistoryIntent, type HistoryQuote } from "@/lib/storyboard-history-actions";
import { StoryboardHistoryDrawer } from "@/components/storyboard-history-drawer";
import { hasHistoryContent, shotFile, storyboardBillingReview, type HistoryShot } from "@/lib/storyboard-history-export";
import { MediaHistoryWorkspace } from "@/components/media-history-workspace";
import {
  buildStoryboardVideoPrompt,
  inferStoryboardNarration,
  narrationCharacterCount,
  storyboardVideoPromptViolation,
} from "@/lib/storyboard-single-frame-video-prompt";
import { matchStoryboardImport, preferredStoryboardRatio, prepareStoryboardVoiceover } from "@/lib/storyboard-agent-preparation";
import { isRestorableImageExactText } from "@/lib/storyboard-annotation-layout";

type TaskStatus = "idle" | "queued" | "running" | "done" | "failed" | "cancelled";
type BatchMode = "" | "images" | "videos";
type ClipQuote = { duration: number; price: number; mismatch?: number };
type StoryboardBatchAuthorization = { clips?: Map<string, ClipQuote>; storagePause?: string; videoQueue?: StoryboardVideoBatch; isCurrent?: () => boolean; kind: "images" | "videos"; runId: string; settings: string; price: number; referenceUnitPrice: number; tokenBilling?: VideoTokenBillingRequest; inputs: Map<string, string>; started: Set<string> };
type ContinuousProductionAuthorization = {
  owner: string; runId: string; planFingerprint: string; assetFingerprint?: string;
  referencePrice: number; imagePrice: number; imageReferenceRate: number; assetReferenceRate: number; clips: Map<string, ClipQuote>; tokenBilling?: VideoTokenBillingRequest;
  referenceInputs: Map<string, string>; stage: "references" | "images" | "videos";
};
type ContinuousProductionStatus = "idle" | "running" | "waiting" | "paused" | "stopped" | "done";
const WORKBENCH_RATIOS = ["16:9", "9:16", "1:1"] as const;
type WorkbenchRatio = (typeof WORKBENCH_RATIOS)[number];
type VisualAssetRole = "character" | "pet" | "environment" | "prop";
type OwnedVisualAsset = DrawerVisualAsset;
type VisualAssetBatchAuthorization = { isCurrent?: () => boolean; runId: string; modelId: string; resolution: string; ratio: WorkbenchRatio; price: number; referenceUnitPrice: number; inputs: Map<string, string>; started: Set<string> };

type StoryboardImageRequestSnapshot = ShotSource & {
  chainContext?: StoryboardChainRequest;
  runId: string;
  cardId: string;
  cardOrder: number;
  prompt: string;
  modelId: string;
  aspectRatio: WorkbenchRatio;
  resolution: string;
  exactText?: string;
  referenceImageUrls: string[];
  presetReferences?: ImagePresetReference[];
  visualAssetRefs?: StoryboardVisualAssetRef[];
  strictSingleSubmit: boolean;
  /** A new explicit user generation gets a new ordinal; recovery keeps the original ordinal. */
  attemptOrdinal?: number;
};

type StoryboardImageAttemptState =
  | "not_found"
  | "processing"
  | "completed"
  | "expired"
  | "provider_completed_pending_delivery"
  | "unknown"
  | "rejected";

type StoryboardImageAttemptStatus = {
  state?: StoryboardImageAttemptState;
  providerEvidence?: { transportState?: string };
  code?: string;
  stopDisposition?: "tracking";
  canRecover?: boolean;
  canResubmit?: boolean;
  sameKeyCanResubmit?: boolean;
  deliveryReady?: boolean;
  assetId?: string;
  recordId?: string;
  deliveryMode?: "provider_url" | "inline_ephemeral";
  generationCompleted?: boolean;
  mediaAvailable?: boolean;
  cashCharged?: number;
  idempotencyReplayed?: boolean;
  retryAfterMs?: number;
  message?: string;
  error?: string;
};

function pendingShotImageNotice(order: number, retry = false) {
  return retry ? `分段${order}的原生图结果仍待确认，已禁止重复提交` : `分段${order}结果待确认，已保留原请求并禁止重复提交`;
}

function clearResolvedShotNotice(message: string, order: number) {
  return message === pendingShotImageNotice(order) || message === pendingShotImageNotice(order, true)
    || message.startsWith(`分段 ${order} · 停止核对中`) ? "" : message;
}

/** Completed inline receipt fields are independent of preview availability. */
function storyboardGeneratedReceiptFields(value: unknown): Partial<WorkbenchCard> | null {
  const receipt = projectGeneratedImageClientReceipt(value);
  if (!receipt) return null;
  const data = value as Record<string, unknown>;
  const outputPolicyVersion = data.outputPolicyVersion === "image_output_policy.v1" || data.outputPolicyVersion === "image_output_policy.v2" ? data.outputPolicyVersion : undefined;
  const deliveryExpectedPixelSize = typeof data.deliveryExpectedPixelSize === "string" && /^[1-9]\d{1,5}x[1-9]\d{1,5}$/u.test(data.deliveryExpectedPixelSize) ? data.deliveryExpectedPixelSize : undefined;
  return { imageRecordId: receipt.recordId, imageDeliveryMode: receipt.deliveryMode,
    imageMediaState: undefined, ...(deliveryExpectedPixelSize ? { imageDeliveryExpectedPixelSize: deliveryExpectedPixelSize } : {}),
    ...(outputPolicyVersion ? { imageOutputPolicyVersion: outputPolicyVersion } : {}),
    imagePriceCharged: receipt.cashCharged, imageBillingState: value && typeof value === "object" && "idempotencyReplayed" in value && value.idempotencyReplayed === true ? "restored" : "settled" };
}
function storyboardInlineReceiptFields(value: unknown): Partial<WorkbenchCard> | null {
  const receipt = storyboardGeneratedReceiptFields(value);
  return receipt?.imageDeliveryMode === "inline_ephemeral" ? receipt : null;
}

function isWorkbenchRatio(value: unknown): value is WorkbenchRatio {
  return WORKBENCH_RATIOS.includes(value as WorkbenchRatio);
}

type WorkbenchCard = {
  chainAnchorConfirmation?: StoryboardChainAnchorConfirmation;
  continuityChoice?: ShotContinuity;
  continuousImageInputFingerprint?: string;
  continuousVideoInputFingerprint?: string;
  id: string;
  order: number;
  sourceNumber?: number;
  label?: string;
  narration?: string;
  imagePrompt: string;
  imageExactText?: string;
  imageTextLayoutEnabled?: boolean;
  imageAnnotationIssue?: string;
  videoPrompt: string;
  videoInputs?: StoryboardVideoInputs;
  directorExecution?: StoryboardDirectorExecution;
  referenceImageUrls: string[];
  visualAssetRefs?: StoryboardVisualAssetRef[];
  visualAssetRefsMode?: "legacy" | "explicit";
  visualAssetSelectionMode?: "project" | "custom";
  sceneId?: string;
  sceneZone?: string;
  styleLock?: string;
  sceneLock?: string;
  camera?: string;
  dynamicState?: string[];
  capabilityGaps?: string[];
  bottomPanelRole?: StoryboardBottomPanelRole;
  qualityChecks?: StoryboardQualityCheck[];
  wardrobeChangeEvents?: StoryboardWardrobeChangeEvent[];
  imageStatus: TaskStatus;
  imageReferenceState?: "stale";
  imageUrl?: string;
  imageRef?: GeneratedImageReference;
  imageRecordId?: string;
  imageDeliveryMode?: "provider_url" | "inline_ephemeral";
  imageMediaState?: StoryboardImageMediaState;
  imageDeliveryExpectedPixelSize?: string;
  imageOutputPolicyVersion?: "image_output_policy.v1" | "image_output_policy.v2";
  imageAssetId?: string;
  imageStorageKey?: string;
  imageWidth?: number;
  imageHeight?: number;
  videoSourceImageUrl?: string;
  imageError?: string;
  imageSubmittedAt?: number;
  imageValidatedAt?: number;
  imageModelIdUsed?: string;
  imageModelNameUsed?: string;
  imageClientRequestId?: string;
  imageClientTraceId?: string;
  imageClientRequestFingerprint?: string;
  imageRequestSnapshot?: StoryboardImageRequestSnapshot;
  imageAttemptOrdinal?: number;
  imageQuotedPrice?: number;
  imagePriceCharged?: number;
  imageBillingState?: "pending" | "settled" | "restored" | "not_charged";
  imageRecoveryReady?: boolean;
  imageWaitStopped?: boolean;
  removedFromEditor?: boolean;
  imageRetryBlocked?: boolean;
  videoStatus: TaskStatus;
  videoUrl?: string;
  videoError?: string;
  videoTaskId?: string;
  videoClientRequestId?: string;
  videoClientRequestFingerprint?: string;
  videoTaskModelId?: string;
  videoTaskModelName?: string;
  videoTaskDuration?: number;
  videoSupportsRemoteCancel?: boolean;
  videoContentUrl?: string;
  videoProgress?: number;
  videoStartedAt?: number;
  videoLastCheckedAt?: number;
  videoStatusDetail?: string;
  videoPollFailures?: number;
  videoMonitoringPaused?: boolean;
  videoCanCancelQueued?: boolean;
  videoLifecycle?: AutodlH3LifecycleView;
  videoLifecycleError?: string;
  videoRetryable?: boolean;
  videoSameRequestKeyRequired?: boolean;
  videoBillingState?: string;
  videoPriceCharged?: number;
};

type WorkbenchVideoContract = {
  modelId: string;
  resolution: string;
  duration: number;
  ratio: WorkbenchRatio;
};

type WorkbenchRun = {
  highEnergyDirector?: true;
  executionMode?: StoryboardExecutionMode;
  chainRevision?: number;
  smartContinuity?: boolean;
  draftImportNotice?: string;
  directorIntake?: StoryboardDirectorIntakeState;
  id: string;
  createdAt: number;
  updatedAt: number;
  lastSubmittedAt?: number;
  ratio: WorkbenchRatio;
  imageRatio?: WorkbenchRatio;
  imageResolution: string;
  videoResolution: string;
  videoDuration: number;
  videoDurationMode?: "auto" | "manual";
  imageModelId: string;
  videoModelId: string;
  videoContract?: WorkbenchVideoContract;
  wardrobePlan?: StoryboardWardrobePlan;
  visualAssetPlan?: StoryboardVisualAssetPlan;
  visualAssetWorkspace?: StoryboardVisualAssetWorkspace;
  environmentGroups?: Array<{
    sceneId: string;
    name: string;
    fixedAnchors: string[];
    zones: string[];
    availableAngles: Array<"wide" | "front" | "side" | "reverse" | "detail">;
    allowedSegmentKinds: string[];
  }>;
  cards: WorkbenchCard[];
  title: string;
};

type StoryboardImageFailureRecord = {
  id: string;
  createdAt: number;
  prompt: string;
  publicModelId: string;
  modelName: string;
  aspectRatio: string;
  resolution: string;
  referenceCount: number;
  quotedPriceYuan: number;
  error: { message: string };
  billing: { state: "charged" | "not_charged" | "exempt" | "unknown"; chargedAmount?: number };
  canLoadForRetry: boolean;
  retryBlockReason?: string;
};

function resetFailedVideoCardsForModelSwitch(cards: WorkbenchCard[]): WorkbenchCard[] {
  return cards.map((card) => card.videoStatus === "failed" && card.videoRetryable === true && card.videoSameRequestKeyRequired !== true
    ? {
        ...card,
        videoStatus: "idle" as const,
        videoError: undefined,
        videoTaskId: undefined,
        videoClientRequestId: undefined,
        videoClientRequestFingerprint: undefined,
        videoTaskModelId: undefined,
        videoTaskModelName: undefined,
        videoTaskDuration: undefined,
        videoSupportsRemoteCancel: undefined,
        videoContentUrl: undefined,
        videoProgress: undefined,
        videoStartedAt: undefined,
        videoLastCheckedAt: undefined,
        videoStatusDetail: undefined,
        videoPollFailures: 0,
        videoMonitoringPaused: undefined,
        videoLifecycle: undefined,
        videoLifecycleError: undefined,
        videoRetryable: undefined,
        videoBillingState: undefined,
        videoPriceCharged: undefined,
      }
    : card);
}

type GeneralScriptHandoffPanelState =
  | { status: "hidden" }
  | { status: "ready"; handoff: ParsedGeneralScriptStoryboardHandoff }
  | { status: "error"; code: GeneralScriptHandoffErrorCode; error: string }
  | { status: "imported"; handoff: ParsedGeneralScriptStoryboardHandoff };

type AgentHandoffPanelState =
  | { status: "hidden" }
  | { status: "ready"; handoff: AgentWorkbenchHandoffEnvelope; plan: StoryboardCanvasImportPlan }
  | { status: "error"; error: string }
  | { status: "imported"; handoff: AgentWorkbenchHandoffEnvelope; plan: StoryboardCanvasImportPlan };

type LegacyReview = {
  reviewId?: string;
  run?: Record<string, unknown> & {
    id?: string;
    createdAt?: number;
    updatedAt?: number;
    lastSubmittedAt?: number;
    ratio?: WorkbenchRatio;
    imageResolution?: string;
    videoResolution?: string;
    videoDuration?: number;
    videoDurationMode?: "auto" | "manual";
    imageModelId?: string;
    videoModelId?: string;
    videoContract?: Partial<WorkbenchVideoContract>;
    project?: {
      title?: string;
      segments?: Array<Record<string, unknown> & {
        order?: number;
        narration?: string;
        storyboardImagePrompt?: string;
        videoPrompt?: string;
        imageStatus?: TaskStatus;
        imageUrl?: string;
        videoSourceImageUrl?: string;
        imageError?: string;
        imageSubmittedAt?: number;
        videoStatus?: TaskStatus;
        videoUrl?: string;
        videoError?: string;
        videoTaskId?: string;
        videoTaskModelId?: string;
        videoContentUrl?: string;
        videoProgress?: number;
        videoStartedAt?: number;
        videoLastCheckedAt?: number;
        videoStatusDetail?: string;
        videoPollFailures?: number;
        videoMonitoringPaused?: boolean;
        videoLifecycle?: AutodlH3LifecycleView;
        videoLifecycleError?: string;
      }>;
    };
    cards?: WorkbenchCard[];
    title?: string;
  };
};

type ImageModel = ImageModelIdentity & {
  id: string;
  pixelLabels?: string[];
  name: string;
  displayName?: string;
  display_name?: string;
  variantLabel?: string;
  avatarUrl?: string;
  model_name: string;
  provider?: string;
  selling_price?: number;
  supports_image_input?: boolean;
  requiresImage?: boolean;
  minReferenceImages?: number;
  resolution_options?: string[];
  default_resolution?: string;
  resolution_prices?: Record<string, number>;
  referenceImageUnitPrice?: number;
  aspectRatios?: WorkbenchRatio[];
  family?: "gpt" | "gemini" | "qwen" | "other";
  available: boolean;
  priceReady: boolean;
  generationReady: boolean;
  availabilityMessage?: string;
};

type VideoModel = {
  variablePerUseDuration?: boolean;
  directoryWarning?: string;
  directoryUnconfirmed?: boolean;
  durationBehavior?: VideoDurationBehavior;
  id: string;
  name: string;
  displayName?: string;
  display_name?: string;
  variantLabel?: string;
  avatarUrl?: string;
  pricePerUse?: number;
  durationSeconds: number;
  minDuration: number;
  maxDuration: number;
  durationMode: "fixed" | "discrete" | "range";
  nativeDurations?: number[];
  supportsImageInput: boolean;
  requiresImage: boolean;
  requiresSourceVideo: boolean;
  supportsSourceVideoInput?: boolean;
  capabilitiesVerified?: boolean;
  firstFrameRatioPolicy?: "adaptive";
  showFirstFrame?: boolean; showLastFrame?: boolean; showReferenceImages?: boolean; showAudioInputs?: boolean;
  compatibilityCode?: string;
  supportsAudioInput: boolean;
  supportsPrompt: boolean;
  workflowInputMode: string;
  referenceAspectRatioPolicy: "same" | "independent";
  minReferenceImages: number;
  maxReferenceImages: number;
  minReferenceAudios?: number;
  maxReferenceAudios: number;
  requiresFirstFrame?: boolean;
  requiresLastFrame?: boolean;
  referenceInputMode?: string;
  resolutionTier?: string;
  resolutionOptions: string[];
  defaultResolution: string;
  resolutionPrices: Record<string, number>;
  resolutionLabels?: Record<string, string>;
  aspectRatios: WorkbenchRatio[];
  billingUnit: "per_use" | "output_second" | "token";
  explicitlyFree?: boolean;
  tokenPricing?: VideoTokenPublicPricing;
  workspaceSurfaces: string[];
  supportsRemoteCancel: boolean;
  available: boolean;
  priceReady: boolean;
  generationReady: boolean;
  readinessMessage: string;
  availabilityMessage: string;
  durationStep?: number;
};

type ModelApiRecord = Record<string, unknown> & {
  capabilities?: Record<string, unknown>;
};

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function firstNumber(fallback: number, ...values: unknown[]) {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return fallback;
}

function firstBoolean(fallback: boolean, ...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return fallback;
}

function firstOptionalBoolean(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

function firstOptionalNumber(...values: unknown[]) {
  for (const value of values) {
    const parsed = Number(value);
    if (value !== null && value !== undefined && value !== "" && Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

function stringList(...values: unknown[]) {
  for (const value of values) {
    if (Array.isArray(value)) {
      return value.map((item) => String(item || "").trim()).filter(Boolean);
    }
  }
  return [];
}

function numberList(...values: unknown[]) {
  for (const value of values) {
    if (Array.isArray(value)) {
      return value.map(Number).filter((item) => Number.isFinite(item) && item > 0);
    }
  }
  return [];
}

function normalizeImageModel(record: ModelApiRecord): ImageModel {
  const capabilities = record.capabilities || {};
  const maxReferences = firstNumber(Number.NaN, capabilities.maxReferenceImages, record.max_reference_images);
  const maxCharacters = firstNumber(Number.NaN, capabilities.maxCharacterReferences, record.max_character_references);
  const displayName = firstText(record.displayName, record.display_name, record.name, "通用生图模型");
  const resolutionOptions = stringList(capabilities.resolutionOptions, record.resolutionOptions, record.resolution_options);
  const resolutionPrices = parsePublicImageResolutionPrices(capabilities.resolutionPrices);
  const sellingPrice = firstOptionalNumber(record.publicPrice, record.selling_price, record.price_per_use);
  const hasCompletePrice = Number.isFinite(sellingPrice)
    || (resolutionOptions.length > 0 && resolutionOptions.every((resolution) => Number.isFinite(resolutionPrices[resolution.toUpperCase()])));
  const declaredPriceReady = firstBoolean(hasCompletePrice, capabilities.priceReady, record.priceReady);
  return {
    id: firstText(record.id),
    name: displayName,
    displayName,
    display_name: displayName,
    variantLabel: firstText(record.variantLabel, record.variant_label),
    avatarUrl: firstText(record.avatarUrl, record.avatar_url),
    model_name: firstText(record.model_name, displayName),
    provider: typeof record.provider === "string" ? record.provider : undefined,
    selling_price: sellingPrice,
    pixelLabels: stringList(capabilities.resolutionLabels),
    supports_image_input: firstBoolean(false, capabilities.supportsImageInput, record.supportsImageInput, record.supports_image_input),
    requiresImage: firstBoolean(false, capabilities.requiresImage, record.requiresImage),
    minReferenceImages: firstOptionalNumber(capabilities.minReferenceImages, record.minReferenceImages) ?? 0,
    supports_reference_input: firstBoolean(false, capabilities.supportsReferenceInput, record.supportsReferenceInput, record.supports_reference_input, capabilities.supportsImageInput, record.supportsImageInput, record.supports_image_input),
    ...(Number.isFinite(maxReferences) ? { max_reference_images: maxReferences } : {}),
    ...(Number.isFinite(maxCharacters) ? { max_character_references: maxCharacters } : {}),
    reference_input_mode: ["none", "single", "multi"].includes(String(capabilities.referenceInputMode)) ? capabilities.referenceInputMode as ImageModelIdentity["reference_input_mode"] : undefined,
    identity_reference_level: ["none", "single-subject", "multi-subject"].includes(String(capabilities.identityReferenceLevel)) ? capabilities.identityReferenceLevel as ImageModelIdentity["identity_reference_level"] : undefined,
    reference_capability_label: firstText(capabilities.referenceCapabilityLabel, record.reference_capability_label),
    resolution_options: resolutionOptions,
    default_resolution: firstText(capabilities.defaultResolution, record.defaultResolution, record.default_resolution),
    resolution_prices: resolutionPrices,
    referenceImageUnitPrice: Number(capabilities.referenceImageUnitPrice ?? 0),
    aspectRatios: stringList(capabilities.aspectRatios, record.aspectRatios).filter(isWorkbenchRatio),
    family: normalizeImageFamily(firstText(capabilities.family), displayName, firstText(record.model_name), firstText(record.provider)),
    available: firstBoolean(true, capabilities.available, record.available),
    priceReady: declaredPriceReady && hasCompletePrice,
    generationReady: firstBoolean(true, capabilities.generationReady, record.generationReady, record.generation_ready),
    availabilityMessage: firstText(capabilities.availabilityMessage, record.availabilityMessage, record.availability_message),
  };
}

function normalizeImageFamily(...values: string[]): ImageModel["family"] {
  const identity = values.filter(Boolean).join(" ").toLowerCase();
  if (/gpt[\s_-]*image|openai[\s_-]*gpt[\s_-]*image/u.test(identity)) return "gpt";
  if (/gemini|google[\s_-]*image|nano[\s_-]*banana|imagen/u.test(identity)) return "gemini";
  if (/qwen[\s_-]*image/u.test(identity)) return "qwen";
  return "other";
}

export function selectStoryboardImageModels(models: ImageModel[]) {
  const seen = new Set<string>();
  return models.filter((model) => {
    if (!model.id || seen.has(model.id)) return false;
    seen.add(model.id);
    return true;
  });
}

function storyboardImageModelSelectionIssue(model: ImageModel) {
  // This message only reaches administrator/selection diagnostics; the public
  // rail renders a stable product label through publicModelSelectionLabel.
  if (!model.available || !model.priceReady || !model.generationReady) return model.availabilityMessage || "当前不可提交";
  return "";
}

function publicModelSelectionLabel(selectionIssue: string) {
  return selectionIssue ? "当前无法生成" : "";
}

/**
 * Keep provider/readiness diagnostics out of the customer workbench.  The
 * server still returns the detailed reason for admin telemetry, while the
 * workbench receives one stable status label.  Input-shape guidance remains
 * specific because it tells the user how to correct the current request.
 */
function publicModelSelectionNotice(selectionIssue: string, subject = "模型") {
  const issue = String(selectionIssue || "").trim();
  if (!issue) return "";
  if (/(?:核验|核对|待配置|配置待|适配|上游|通道|渠道|端点|接口|https?:\/\/|\/v\d+\/|usage\.)/iu.test(issue)) {
    return "当前无法生成，请选择其他模型或稍后重试";
  }
  if (/^(?:不支持故事板图片输入|需要源视频，不能用于故事板图片|需要分别提供首帧和尾帧，当前工作台不支持|需要音频输入，请在 AI 视频制作的对应模式使用|至少需要 \d+ 张参考图；分镜每张卡片仅提交一张故事板，请在视频制作页使用|当前模型不接收故事板图片)$/u.test(issue)
    || /(?:比例|提示词|Prompt|源视频|参考图|首帧|尾帧|音频输入|故事板图片|清晰度|预设|临时图片|已验证分镜图|当前工作台不支持|输入)/iu.test(issue)) {
    return issue;
  }
  if (/图片模型尚未加载/u.test(issue)) return "生图模型尚未加载，请稍后重试";
  if (/视频模型尚未加载/u.test(issue)) return "视频模型尚未加载，请稍后重试";
  return `${subject}${publicModelSelectionLabel(issue)}，请选择其他模型或稍后重试`;
}

function normalizeVideoModel(record: ModelApiRecord): VideoModel {
  const capabilities = record.capabilities || {};
  const displayName = firstText(record.displayName, record.display_name, record.name, "通用视频模型");
  const durationSeconds = firstNumber(10, capabilities.defaultDuration, record.durationSeconds, record.duration_seconds, capabilities.minDuration);
  const nativeDurations = numberList(capabilities.nativeDurations, record.nativeDurations);
  const maxDuration = firstNumber(durationSeconds, capabilities.maxDuration, record.maxDuration, record.max_duration, nativeDurations.at(-1));
  const minDuration = firstNumber(Math.min(durationSeconds, maxDuration), capabilities.minDuration, record.minDuration, nativeDurations[0]);
  const ratios = stringList(capabilities.aspectRatios, record.aspectRatios)
    .filter(isWorkbenchRatio);
  const resolutionCapabilities = getVideoResolutionCapabilities(record);
  const resolutionOptions = resolutionCapabilities.options;
  const defaultResolution = resolutionCapabilities.defaultResolution;
  const pricePerUse = firstOptionalNumber(record.publicPrice, record.pricePerUse, record.price_per_use);
  const billingUnit = getVideoBillingUnit(record);
  const tokenPricing = readVideoTokenPublicPricing(record.tokenPricing);
  const hasCompletePrice = billingUnit === "token" ? Boolean(tokenPricing) : (Number.isFinite(pricePerUse)
    || (resolutionOptions.length > 0 && resolutionOptions.every((resolution) => Number.isFinite(resolutionCapabilities.publicPrices[resolution]))));
  const declaredPriceReady = firstBoolean(hasCompletePrice, capabilities.priceReady, record.priceReady, record.price_ready);
  return {
    id: firstText(record.id),
    name: displayName,
    displayName,
    display_name: displayName,
    variantLabel: firstText(record.variantLabel, record.variant_label),
    avatarUrl: firstText(record.avatarUrl, record.avatar_url),
    pricePerUse,
    durationSeconds,
    minDuration,
    maxDuration,
    durationMode: ["fixed", "discrete", "range"].includes(String(capabilities.durationMode || record.durationMode))
      ? String(capabilities.durationMode || record.durationMode) as VideoModel["durationMode"]
      : maxDuration > durationSeconds ? "range" : "fixed",
    nativeDurations,
    variablePerUseDuration: capabilities.variablePerUseDuration === true,
    durationBehavior: readVideoDurationBehavior(capabilities.durationBehavior),
    supportsImageInput: firstBoolean(false, capabilities.supportsImageInput, record.supportsImageInput, record.supports_image_input),
    requiresImage: firstBoolean(false, capabilities.requiresImage, record.requiresImage, record.requires_image),
    requiresSourceVideo: firstBoolean(false, capabilities.requiresSourceVideo, record.requiresSourceVideo, record.requires_source_video),
    supportsSourceVideoInput: firstBoolean(false, capabilities.supportsSourceVideoInput, record.supportsSourceVideoInput),
    capabilitiesVerified: capabilities.capabilitiesVerified !== false,
    firstFrameRatioPolicy: capabilities.firstFrameRatioPolicy === "adaptive" ? "adaptive" : undefined,
    showFirstFrame: firstOptionalBoolean(capabilities.showFirstFrame),
    showLastFrame: firstOptionalBoolean(capabilities.showLastFrame),
    showReferenceImages: firstOptionalBoolean(capabilities.showReferenceImages),
    showAudioInputs: firstOptionalBoolean(capabilities.showAudioInputs),
    compatibilityCode: publicVideoModelCompatibilityCode(capabilities.compatibilityCode),
    supportsAudioInput: firstBoolean(false, capabilities.supportsAudioInput, record.supportsAudioInput, record.supports_audio_input),
    referenceInputMode: firstText(capabilities.workflowInputMode, capabilities.referenceInputMode, record.workflowInputMode, record.referenceInputMode, record.reference_input_mode),
    workflowInputMode: firstText(capabilities.workflowInputMode, capabilities.referenceInputMode, record.workflowInputMode, record.referenceInputMode),
    referenceAspectRatioPolicy: firstText(capabilities.referenceAspectRatioPolicy, record.referenceAspectRatioPolicy) === "independent" ? "independent" : "same",
    supportsPrompt: firstBoolean(true, capabilities.supportsPrompt, record.supportsPrompt),
    minReferenceImages: firstNumber(0, capabilities.minReferenceImages, record.minReferenceImages),
    maxReferenceImages: firstNumber(1, capabilities.maxReferenceImages, record.maxReferenceImages),
    minReferenceAudios: firstOptionalNumber(capabilities.minReferenceAudios, record.minReferenceAudios),
    maxReferenceAudios: firstNumber(0, capabilities.maxReferenceAudios, record.maxReferenceAudios),
    requiresFirstFrame: firstOptionalBoolean(capabilities.requiresFirstFrame, record.requiresFirstFrame),
    requiresLastFrame: firstOptionalBoolean(capabilities.requiresLastFrame, record.requiresLastFrame),
    resolutionTier: firstText(capabilities.resolutionTier, record.resolutionTier, defaultResolution),
    resolutionOptions,
    defaultResolution: resolutionOptions.includes(defaultResolution) ? defaultResolution : resolutionOptions[0] || defaultResolution,
    resolutionPrices: resolutionCapabilities.publicPrices,
    resolutionLabels: resolutionCapabilities.labels,
    aspectRatios: ratios.length > 0 ? ratios : ["16:9", "9:16"],
    billingUnit,
    explicitlyFree: capabilities.explicitlyFree === true,
    tokenPricing,
    workspaceSurfaces: stringList(capabilities.workspaceSurfaces, record.workspaceSurfaces),
    supportsRemoteCancel: firstBoolean(false, capabilities.supportsRemoteCancel, record.supportsRemoteCancel, record.supports_remote_cancel),
    available: firstBoolean(true, capabilities.available, record.available),
    priceReady: declaredPriceReady && hasCompletePrice,
    generationReady: capabilities.availabilityCode !== "LEGACY_ALIAS_UNAVAILABLE" && capabilities.availabilityCode !== "GROUP_MODEL_UNAVAILABLE"
      && firstBoolean(true, capabilities.generationReady, record.generationReady, record.generation_ready),
    directoryWarning: capabilities.availabilityCode === "MODEL_NOT_LISTED" ? "当前组未列出 · 请核对型号" : undefined,
    directoryUnconfirmed: capabilities.availabilityCode === "DIRECTORY_UNCONFIRMED",
    readinessMessage: capabilities.availabilityCode === "LEGACY_ALIAS_UNAVAILABLE" ? "当前组未列出旧版 Omni，可改选 Omni 1.2 Flash" : firstText(capabilities.readinessMessage, record.readinessMessage, record.readiness_message),
    availabilityMessage: firstText(capabilities.availabilityMessage, record.availabilityMessage, record.availability_message),
    durationStep: firstNumber(0, capabilities.durationStep, record.durationStep, record.duration_step) || undefined,
  };
}

function effectiveImageRatio(run: Pick<WorkbenchRun, "ratio" | "imageRatio">): WorkbenchRatio {
  return run.imageRatio ?? run.ratio;
}
function supportedImageRatios(model?: ImageModel): WorkbenchRatio[] {
  return model?.aspectRatios?.length ? WORKBENCH_RATIOS.filter(ratio => model.aspectRatios!.includes(ratio)) : [...WORKBENCH_RATIOS];
}
function supportedVideoRatios(model?: VideoModel): WorkbenchRatio[] {
  return model?.aspectRatios?.length ? WORKBENCH_RATIOS.filter(ratio => model.aspectRatios.includes(ratio)) : [...WORKBENCH_RATIOS];
}
function allowsIndependentReferenceRatio(model?: VideoModel) {
  return model?.referenceAspectRatioPolicy === "independent" && model.workflowInputMode === "flexible_image"
    && !model.requiresFirstFrame && !model.requiresLastFrame;
}

function plannedCastIssue(run: WorkbenchRun, card: WorkbenchCard, limit: number) {
  const plan = run.visualAssetPlan;
  if (plan?.mode !== "selected" || !run.directorIntake) return "";
  try {
    const selected = new Set(requestedVisualAssetIds(card, plan));
    return storyboardCastIssue(plan.assets.filter(asset => selected.has(asset.id)), limit);
  } catch { return "角色选择已变化，请重新核对本段参考"; }
}

/** Count selected roles even while signed URLs are still being restored. */
function plannedImageReferences(run: WorkbenchRun, card: WorkbenchCard) {
  if (run.visualAssetPlan?.mode !== "selected") return card.referenceImageUrls.length;
  try {
    const ids = requestedVisualAssetIds(card, run.visualAssetPlan);
    const unbound = ids.filter(id => {
      const ref = card.visualAssetRefs?.find(item => item.assetId === id);
      return !card.referenceImageUrls.includes(ref?.boundReferenceUrl || ref?.ownedReferenceUrl || "");
    });
    return card.referenceImageUrls.length + unbound.length;
  } catch { return card.referenceImageUrls.length; } // Submission still validates the original plan.
}

// Compare input identity while ignoring known expiring transport signatures.
function storyboardImageSubmissionInput(run: WorkbenchRun, card: WorkbenchCard) {
  return JSON.stringify({ runId: run.id, modelId: run.imageModelId, resolution: run.imageResolution,
    ratio: effectiveImageRatio(run), videoDuration: run.videoDuration, plan: run.visualAssetPlan,
    continuity: run.smartContinuity && [card.continuityChoice, card.sceneId, card.sceneZone, run.cards.map(item => item.id)],
    directorIntake: run.directorIntake, cardId: card.id, order: card.order, prompt: card.imagePrompt,
    narration: card.narration,
    references: card.referenceImageUrls, visualAssetRefs: card.visualAssetRefs,
    selectionMode: card.visualAssetSelectionMode, refsMode: card.visualAssetRefsMode,
  }, (_key, value) => {
    if (typeof value !== "string" || !/^https?:\/\//iu.test(value)) return value;
    try {
      const url = new URL(value);
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:q-signature|q-sign-.+|q-ak|q-key-time|q-header-list|q-url-param-list|x-amz-.+|x-cos-.+|signature|expires|OSSAccessKeyId|GoogleAccessId)$/iu.test(key)) url.searchParams.delete(key);
      }
      url.searchParams.sort(); return url.toString();
    } catch { return value; }
  });
}

function historyAuthorizationKey(auth: StoryboardBatchAuthorization) {
  return JSON.stringify([auth.runId, auth.kind, auth.settings, auth.price, auth.referenceUnitPrice, auth.tokenBilling, [...auth.inputs], [...(auth.clips ?? [])]]);
}

function batchSettings(run: WorkbenchRun, kind: "images" | "videos") {
  return JSON.stringify(kind === "images"
    ? [run.imageModelId, run.imageResolution, effectiveImageRatio(run), run.videoDuration, run.visualAssetPlan,
        run.smartContinuity && run.cards.map(card => [card.id, card.imagePrompt, card.sceneId, card.sceneZone, card.continuityChoice])]
    : [run.videoModelId, run.videoResolution, run.videoDuration, run.videoDurationMode, run.ratio, effectiveImageRatio(run), run.videoContract]);
}
function batchCardInput(card: WorkbenchCard, kind: "images" | "videos") {
  return JSON.stringify(kind === "images"
    ? [card.imagePrompt, card.referenceImageUrls, card.visualAssetRefs, card.narration]
    : [card.videoPrompt, card.directorExecution, normalizeStoryboardVideoInputs(card.videoInputs), card.imageRef, card.imageUrl, card.videoSourceImageUrl, card.imageRecordId, card.imageAssetId, card.imageStorageKey, card.imageWidth, card.imageHeight, card.imageRequestSnapshot?.aspectRatio, card.narration]);
}
function assertBatchSnapshotCurrent(run: WorkbenchRun, cardId: string, kind: "images" | "videos", authorization?: StoryboardBatchAuthorization, expectedInput?: string) {
  if (!authorization) return;
  if (authorization.videoQueue?.pauseReason) throw new Error("本批视频已暂停，本段未提交。");
  if (authorization.isCurrent && !authorization.isCurrent()) throw new Error("连续制作已暂停或输入已改变，本段未提交。");
  const card = run.cards.find(item => item.id === cardId);
  if (!card || card.removedFromEditor || run.id !== authorization.runId || batchSettings(run, kind) !== authorization.settings
    || batchCardInput(card, kind) !== (expectedInput ?? authorization.inputs.get(cardId))) throw Object.assign(new Error("批量确认后的参数或参考图片已改变，本段未提交，请重新确认"), { upstreamCalled: false, billed: false, confirmedRejected: true });
}
function assertBatchAuthorization(run: WorkbenchRun, card: WorkbenchCard, kind: "images" | "videos", authorization: StoryboardBatchAuthorization | null, supplied?: StoryboardBatchAuthorization) {
  if (!authorization && !supplied) return;
  if (supplied?.videoQueue?.pauseReason) throw new Error("本批视频已暂停，本段未提交。");
  if (supplied?.isCurrent && !supplied.isCurrent()) throw new Error("连续制作已暂停或输入已改变，本段未提交。");
  if (!authorization || authorization !== supplied || authorization.kind !== kind || authorization.runId !== run.id
    || authorization.settings !== batchSettings(run, kind) || authorization.inputs.get(card.id) !== batchCardInput(card, kind)
    || authorization.started.has(card.id)) throw new Error("批量确认后的项目、模型、参数或提示词已改变，本段未提交；请等待当前批次结束后重新确认");
  authorization.started.add(card.id);
}
const MAX_HISTORY = 20;
const MAX_CARDS = 20;
const MAX_REFERENCES = 9;
// Leave a margin at the five-per-minute image ingress limit.
const IMAGE_SUBMIT_INTERVAL_MS = 12_500;
const VIDEO_SUBMIT_INTERVAL_MS = 10_000;
const VIDEO_POLL_INTERVAL_MS = 8_000;
const H3_LIFECYCLE_POLL_INTERVAL_MS = 2_000;
const MODEL_CATALOG_REQUEST_TIMEOUT_MS = 12_000;
const MODEL_CATALOG_RETRY_DELAYS_MS = [0, 1_000, 3_000, 7_000] as const;
const STRICT_GPT_IMAGE_PUBLIC_ID = "pm_HabdJ5rvD_L3-HUkfMUmGsrm";
const STRICT_AUTODL_H3_SELFHOST_PUBLIC_ID = "pm_tabUjazl2a7DJ2POEriC-Ogo";
function isAutodlH3LifecycleTaskId(value: unknown): boolean {
  return /^h3q_[a-f0-9]+$/u.test(String(value || ""));
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function abortableDelay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("任务已终止", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", handleAbort);
      resolve();
    }, ms);
    const handleAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("任务已终止", "AbortError"));
    };
    signal.addEventListener("abort", handleAbort, { once: true });
  });
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError"
    || error instanceof Error && error.name === "AbortError";
}

function isActiveVideoStatus(status: TaskStatus) {
  return status === "queued" || status === "running";
}

const STORYBOARD_RECOVERY_NOTICE = "正在核对工作台恢复记录；原生成任务不会重复提交。";

function clearStoryboardRecoveryNotice(current: string) {
  return current === STORYBOARD_RECOVERY_NOTICE ? "" : current;
}

/** 批量视频收尾提示：按卡片真实状态分类；排队/渲染中不是失败，且提醒勿重复提交。 */
function summarizeVideoBatchOutcome(cards: WorkbenchCard[], cardIds: string[]) {
  let done = 0; let failed = 0; let pending = 0; let cancelled = 0; let notSubmitted = 0;
  for (const id of cardIds) {
    const status = cards.find((card) => card.id === id)?.videoStatus;
    if (status === "done") done += 1;
    else if (status === "failed") failed += 1;
    else if (status === "queued" || status === "running") pending += 1;
    else if (status === "cancelled") cancelled += 1;
    else notSubmitted += 1;
  }
  const parts = [`成功${done}个`];
  if (pending) parts.push(`${pending}个仍在生成中`);
  if (failed) parts.push(`失败${failed}个`);
  if (cancelled) parts.push(`已终止${cancelled}个`);
  if (notSubmitted) parts.push(`${notSubmitted}个未提交`);
  const suffix = pending ? "。仍在生成中的任务会在后台继续追踪，请稍后在历史里查看，勿重复提交" : "";
  return `批量视频${pending ? "已提交" : "结束"}：${parts.join("，")}${suffix}`;
}

function videoNeedsRequestReconciliation(card: WorkbenchCard) {
  return isActiveVideoStatus(card.videoStatus)
    && !card.videoTaskId
    && Boolean(card.videoClientRequestId);
}

function normalizeRemoteVideoStatus(status?: string): TaskStatus | "unknown" {
  const normalized = String(status || "").trim().toLowerCase();
  if (["completed", "success", "succeeded", "ready", "done"].includes(normalized)) return "done";
  if (["failed", "error", "failure", "terminated", "expired", "rejected"].includes(normalized)) return "failed";
  if (["cancelled", "canceled"].includes(normalized)) return "cancelled";
  if (["queued", "pending", "waiting", "submitted", "created", "initializing"].includes(normalized)) return "queued";
  if (["processing", "running", "generating", "in_progress", "trimming", "finalizing", "billing_pending", "asset_persisting"].includes(normalized)) return "running";
  return "unknown";
}

function friendlyVideoError(message: string, status?: number) {
  return storyboardVideoErrorMessage(message, status);
}

function formatLastChecked(checkedAt?: number, now = Date.now()) {
  if (!checkedAt) return "等待首次查询";
  const seconds = Math.max(0, Math.floor((now - checkedAt) / 1000));
  return seconds < 2 ? "上次查询：刚刚" : `上次查询：${seconds} 秒前`;
}

function storyboardVideoConfirmationKey(userId: string, runId: string, card: Pick<WorkbenchCard, "id" | "videoClientRequestId">, taskId: string) {
  return [userId, runId, card.id, card.videoClientRequestId || "", taskId].join("\0");
}

const VIDEO_DELIVERY_STAGES = ["已提交", "上游生成", "接收结果", "完成"] as const;

function cardVideoStageIndex(card: WorkbenchCard) {
  if (card.videoStatus === "done") return 3;
  if (card.videoStatus === "queued") return 0;
  const detail = `${card.videoLifecycle?.headline || ""} ${card.videoLifecycle?.detail || ""} ${card.videoStatusDetail || ""}`;
  if (/回传|接收|同步|裁剪|扣费|交付|播放地址|已就绪|finaliz|billing|trimming|asset/iu.test(detail)) return 2;
  return 1;
}

class RetryableImageFileError extends Error {}

function createId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function stableImageRequestDigest(payload: Record<string, unknown>) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function storyboardImageFingerprintPayload(snapshot: StoryboardImageRequestSnapshot) {
  return {
    ...(snapshot.chainContext ? { chainContext: snapshot.chainContext } : {}),
    ...(snapshot.continuityCardId ? { continuityCardId: snapshot.continuityCardId, continuityRecordId: snapshot.continuityRecordId } : {}),
    runId: snapshot.runId,
    cardId: snapshot.cardId,
    prompt: snapshot.prompt,
    modelId: snapshot.modelId,
    aspectRatio: snapshot.aspectRatio,
    resolution: snapshot.resolution,
    exactText: snapshot.exactText || "",
    referenceImageUrls: snapshot.referenceImageUrls,
    visualAssetRefs: snapshot.visualAssetRefs || [],
    ...(snapshot.presetReferences?.length ? { presetReferences: snapshot.presetReferences } : {}),
    ...(Number.isInteger(snapshot.attemptOrdinal) ? { attemptOrdinal: snapshot.attemptOrdinal } : {}),
  };
}

function isStoryboardImageRequestSnapshot(value: unknown): value is StoryboardImageRequestSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as StoryboardImageRequestSnapshot;
  return typeof snapshot.runId === "string" && Boolean(snapshot.runId)
    && typeof snapshot.cardId === "string" && Boolean(snapshot.cardId)
    && Number.isInteger(snapshot.cardOrder) && snapshot.cardOrder > 0
    && typeof snapshot.prompt === "string" && Boolean(snapshot.prompt.trim())
    && typeof snapshot.modelId === "string" && Boolean(snapshot.modelId)
    && isWorkbenchRatio(snapshot.aspectRatio)
    && typeof snapshot.resolution === "string" && Boolean(snapshot.resolution)
    && (snapshot.exactText === undefined || typeof snapshot.exactText === "string" && isRestorableImageExactText(snapshot.exactText))
    && Array.isArray(snapshot.referenceImageUrls)
    && snapshot.referenceImageUrls.every((url) => typeof url === "string" && Boolean(url.trim()))
    && (snapshot.chainContext === undefined || StoryboardChainRequestSchema.safeParse(snapshot.chainContext).success)
    && typeof snapshot.strictSingleSubmit === "boolean"
    && (snapshot.attemptOrdinal === undefined || Number.isInteger(snapshot.attemptOrdinal) && snapshot.attemptOrdinal > 0);
}

function deriveStoryboardImageTraceId(card: WorkbenchCard) {
  const saved = String(card.imageClientTraceId || "").trim();
  if (saved) return saved;
  const key = String(card.imageClientRequestId || "").trim();
  if (key.startsWith("imgkey_")) return `imgtrace_${key.slice("imgkey_".length)}`;
  return key;
}

function visualAssetSelectionError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  if (message.startsWith("VISUAL_ASSET_REFERENCE_NOT_IN_PLAN")) return "该参考仍被分段单独选用，请先修改相关分段的参考选择，再移除项目参考。";
  if (message.startsWith("VISUAL_ASSET_SOURCE_UNRESOLVED")) return "本段选用的参考图尚未就绪或已失效，请查询原任务或选择可读取的参考图。";
  if (message.startsWith("VISUAL_ASSET_REFERENCE_LIMIT")) return "本段实际参考图超过当前模型上限，请减少本段参考选择或手工参考图。";
  if (message.startsWith("VISUAL_ASSET_MULTIPLE_DEFAULT_ENVIRONMENTS")) return "项目默认只能选择一个背景，其他背景可在分段中单独选择。";
  if (message.startsWith("VISUAL_ASSET_")) return "参考选择未通过校验，原引用已保留，请重新确认。";
  return message;
}

function createCard(order: number): WorkbenchCard {
  return {
    id: createId("shot"),
    order,
    narration: "",
    imagePrompt: "",
    imageExactText: "",
    imageTextLayoutEnabled: false,
    videoPrompt: "",
    referenceImageUrls: [],
    visualAssetRefs: [],
    visualAssetSelectionMode: "project",
    imageStatus: "idle",
    videoStatus: "idle",
  };
}

function visualAssetPlanId(assetId: string, index = 0) {
  const compact = assetId.toLowerCase().replace(/[^a-z0-9_-]/gu, "").slice(0, 54);
  return `asset_${compact || index + 1}`.slice(0, 64);
}

function withVisualAssetCandidate(run: WorkbenchRun, candidate: DrawerVisualAsset, originalId = candidate.assetId): WorkbenchRun {
  const workspace = run.visualAssetWorkspace || { drafts: [], candidates: [] };
  const candidates = [candidate, ...workspace.candidates.filter(item => item.assetId !== originalId && item.assetId !== candidate.assetId)];
  return { ...run, updatedAt: Date.now(), visualAssetWorkspace: normalizeStoryboardVisualAssetWorkspace({
    ...workspace, drafts: workspace.drafts, candidates: candidates.map(item => ({ ...item, projectId: isReferenceSessionId(run.id) ? undefined : run.id })),
  }), visualAssetPlan: migrateSavedVisualAssetSource(run.visualAssetPlan, originalId, candidate) };
}

/** A library copy is independent of the immutable director generation receipt. */
function directorAssetExportCandidate(run: WorkbenchRun, selected: DrawerVisualAsset): DrawerVisualAsset {
  const candidate = run.visualAssetWorkspace?.candidates.find(item => item.planId === selected.planId && item.assetId === selected.assetId
    && item.role === selected.role && item.historyRecordId === selected.historyRecordId);
  if (!candidate || !/^[a-f0-9]{64}$/u.test(candidate.historyRecordId || "")
    || candidate.assetId !== `generated_${candidate.historyRecordId}` || candidate.storageKey !== undefined || selected.storageKey !== undefined
    || candidate.source === "platform-preset" || !candidate.prompt?.trim()) {
    throw new Error("这张参考的原生成来源尚未确认，请先恢复原生成图，再保存或采用；图库副本仍保留。");
  }
  // The drawer overlays editable draft text when saving. Keep the actual dispatched prompt.
  return { ...selected, ...candidate, previewUrl: selected.previewUrl };
}

function withDirectorAssetLibrarySave(run: WorkbenchRun, candidate: DrawerVisualAsset): WorkbenchRun {
  const workspace = run.visualAssetWorkspace;
  if (!workspace || !workspace.candidates.some(item => item.planId === candidate.planId && item.assetId === candidate.assetId)) {
    throw new Error("项目候选已变化，图库副本已保留，请重新读取原项目。");
  }
  return { ...run, updatedAt: Date.now(), visualAssetWorkspace: { ...workspace,
    candidates: workspace.candidates.map(item => item.planId === candidate.planId && item.assetId === candidate.assetId ? { ...item, saved: true } : item),
  } };
}

function directorLegacyAssetSlotIds(run: WorkbenchRun): string[] {
  if (run.directorIntake?.phase !== "assets") return [];
  return (run.visualAssetPlan?.assets || []).filter(asset => {
    if ((asset.role !== "character" && asset.role !== "pet") || !asset.referencePrompts.some(reference => reference.kind === "turnaround")) return false;
    const legacy = (value: { assetId: string; historyRecordId?: string; storageKey?: string }) => /^[a-f0-9]{64}$/u.test(value.historyRecordId || "")
      && (value.assetId !== `generated_${value.historyRecordId}` || value.storageKey !== undefined);
    return Boolean(asset.source?.kind === "generated-image-history" && legacy(asset.source))
      || Boolean(run.visualAssetWorkspace?.candidates.some(candidate => candidate.planId === asset.id && candidate.role === asset.role && legacy(candidate)));
  }).map(asset => asset.id);
}

function visualAssetReferenceKind(role: VisualAssetRole, cameraCoverage?: "wide" | "front" | "side" | "reverse" | "detail"): StoryboardVisualAssetRef["referenceKinds"][number] {
  if (role === "environment") return cameraCoverage && cameraCoverage !== "wide" ? "environment-angle" : "environment-wide";
  if (role === "prop") return "prop";
  return "identity";
}

function storyboardCandidateToAsset(candidate: DrawerVisualAsset, plan?: StoryboardVisualAssetPlan): StoryboardVisualAssetPlan["assets"][number] {
  return {
    id: /^[a-z][a-z0-9_-]{2,63}$/u.test(candidate.planId) ? candidate.planId : visualAssetPlanId(candidate.planId), role: candidate.role,
    name: candidate.name.slice(0, 80) || "参考资产", identityLock: `沿用${candidate.name}参考图的外观、色彩、服装、毛发、体型与关键识别特征，跨段落保持同一身份。`,
    tags: candidate.tags || [], customCategory: candidate.customCategory || "",
    ...(candidate.sceneId ? { sceneId: candidate.sceneId } : {}),
    ...(candidate.sceneZone ? { sceneZone: candidate.sceneZone } : {}),
    ...(candidate.cameraCoverage ? { cameraCoverage: candidate.cameraCoverage } : {}),
    ...(candidate.fixedAnchors?.length ? { fixedAnchors: candidate.fixedAnchors } : {}),
    ...(candidate.allowedSegmentKinds?.length ? { allowedSegmentKinds: candidate.allowedSegmentKinds } : {}),
    ...(candidate.derivedFromAssetId ? { derivedFromAssetId: candidate.derivedFromAssetId } : {}),
    allowedChanges: ["姿态", "表情", "镜头位置"], referencePrompts: [{ kind: visualAssetReferenceKind(candidate.role, candidate.cameraCoverage), purpose: `保持${candidate.name}跨镜头一致`, prompt: candidate.prompt?.length && candidate.prompt.length >= 20 ? candidate.prompt.slice(0, 2400) : `以${candidate.name}参考图为固定身份，保持外观、色彩、服装、毛发、体型与关键识别特征一致。` }],
    ...plan?.assets.find(asset => asset.id === candidate.planId),
    derivedFromAssetId: candidate.derivedFromAssetId,
    source: { kind: candidate.source === "platform-preset" ? "platform-preset" : "generated-image-history", assetId: candidate.assetId,
      ...(candidate.source === "platform-preset" ? { presetId: candidate.presetId, presetRevision: candidate.presetRevision } : { historyRecordId: candidate.historyRecordId, storageKey: candidate.storageKey }),
      librarySaved: candidate.saved, modelId: candidate.modelId, modelName: candidate.modelName, quotedPrice: candidate.quotedPrice, createdAt: candidate.createdAt },
  };
}

function visualAssetRoleLabel(role: VisualAssetRole) {
  return role === "character" ? "人物" : role === "pet" ? "宠物" : role === "environment" ? "场景" : "道具";
}

function storyboardIdentityAssetLabel(plan?: StoryboardVisualAssetPlan) {
  const roles = [...new Set((plan?.assets || [])
    .filter(asset => asset.role === "character" || asset.role === "pet")
    .map(asset => visualAssetRoleLabel(asset.role)))];
  return roles.length ? `${roles.join("、")}三视图` : "角色三视图";
}

async function browserImageReady(url: string, timeoutMs = 30_000) {
  const original = await readStoryboardProtectedPreview(url, { timeoutMs: Math.min(timeoutMs, 20_000) });
  const preview = original ? URL.createObjectURL(original) : url;
  try { return await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const timer = window.setTimeout(() => finish(() => reject(new Error("图片加载超时"))), timeoutMs);
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      callback();
    };
    const fail = () => finish(() => reject(new Error("图片无法在浏览器中解码")));
    image.decoding = "async";
    image.onload = async () => {
      try {
        if (typeof image.decode === "function") await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) return fail();
        finish(() => resolve({ width: image.naturalWidth, height: image.naturalHeight }));
      } catch {
        fail();
      }
    };
    image.onerror = fail;
    image.src = preview;
  }); } finally { if (original) URL.revokeObjectURL(preview); }
}

function hasValidatedImage(card: WorkbenchCard) {
  return !card.imageMediaState && card.imageStatus === "done" && Boolean(card.imageUrl) && Boolean(card.imageValidatedAt);
}

function storyboardVideoHandoffImage(card: WorkbenchCard) {
  return hasValidatedImage(card) && card.imageDeliveryMode === "provider_url" && card.imageRef?.recordId === card.imageRecordId
    && !card.imageRecoveryReady && !card.imageRetryBlocked && card.imageReferenceState !== "stale" ? card.imageRef : undefined;
}

/** Cloud hydrate can preserve done/receipt IDs while explicitly rejecting media. */
function isStoryboardChainHydratedReadback(card: WorkbenchCard | undefined, owned: boolean) {
  if (!card || card.imageError || card.imageRetryBlocked || card.imageMediaState) return false;
  // An inline original can still live only in this browser before owned export.
  if (!owned) return true;
  const url = typeof card.imageUrl === "string" ? card.imageUrl.trim() : "";
  if (!url || card.imageRecoveryReady || card.imageReferenceState === "stale"
    || (!/^https?:\/\//iu.test(url) && !(url.startsWith("/") && !url.startsWith("//")))) return false;
  try { return ["http:", "https:"].includes(new URL(url, "https://storyboard.invalid").protocol); }
  catch { return false; }
}

/** A recovered/provider image can be visible before the browser has decoded it.
 * Keep this state separate from the safety gate: video submission still relies
 * on hasValidatedImage, while the UI explains why the button is temporarily
 * locked and automatically becomes actionable when validation patches the card.
 */
function isImageValidationPending(card: WorkbenchCard) {
  return card.imageStatus === "done"
    && Boolean(card.imageUrl)
    && !card.imageStorageKey
    && !card.imageValidatedAt
    && card.imageDeliveryMode !== "inline_ephemeral";
}

function isCompletedInlineImageReceipt(card: WorkbenchCard) {
  return card.imageStatus === "done"
    && card.imageDeliveryMode === "inline_ephemeral"
    && typeof card.imageRecordId === "string" && /^[a-f0-9]{64}$/u.test(card.imageRecordId)
    && typeof card.imagePriceCharged === "number" && Number.isFinite(card.imagePriceCharged) && card.imagePriceCharged >= 0
    && (card.imageBillingState === "settled" || card.imageBillingState === "restored");
}

function isUnavailableCompletedInlineImage(card: WorkbenchCard) {
  return isCompletedInlineImageReceipt(card) && !hasValidatedImage(card);
}

function imageAttemptNeedsResolution(card: WorkbenchCard) {
  if (isCompletedInlineImageReceipt(card) || isUnavailableCompletedStoryboardImage(card)) return false;
  return card.imageStatus === "running"
    || card.imageStatus === "queued"
    || card.imageRecoveryReady === true
    || card.imageRetryBlocked === true;
}

function summarizeImageBatchOutcome(cards: WorkbenchCard[], cardIds: string[]) {
  const counts = { done: 0, failed: 0, generating: 0, delivering: 0, uncertain: 0, unavailable: 0, notSubmitted: 0 };
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  for (const id of cardIds) {
    const card = cardsById.get(id);
    if (!card) { counts.notSubmitted += 1; continue; }
    if (isUnavailableCompletedInlineImage(card) || isUnavailableCompletedStoryboardImage(card)) counts.unavailable += 1;
    else if (card.imageRetryBlocked) counts.uncertain += 1;
    else if (card.imageRecoveryReady || isImageValidationPending(card)) counts.delivering += 1;
    else if (hasValidatedImage(card)) counts.done += 1;
    else if (card.imageStatus === "queued" || card.imageStatus === "running") counts.generating += 1;
    else if (card.imageStatus === "failed") counts.failed += 1;
    else if (card.imageStatus === "done") counts.uncertain += 1;
    else counts.notSubmitted += 1;
  }
  const parts = [`成功${counts.done}个`, `失败${counts.failed}个`];
  if (counts.generating) parts.push(`生成中${counts.generating}个`);
  if (counts.delivering) parts.push(`待交付${counts.delivering}个`);
  if (counts.uncertain) parts.push(`待核对${counts.uncertain}个`);
  if (counts.unavailable) parts.push(`已生成但原图不可用${counts.unavailable}个`);
  if (counts.notSubmitted) parts.push(`未提交${counts.notSubmitted}个`);
  const ongoing = counts.generating + counts.delivering + counts.uncertain > 0;
  let guidance = "";
  if (counts.uncertain || counts.unavailable) guidance = "。请打开对应分段核对原任务与费用，勿重复提交";
  else if (ongoing) guidance = "。可在对应分段查看后续进度，勿重复提交";
  return `批量生图${ongoing ? "进度" : "结束"}：${parts.join("，")}${guidance}`;
}

function storyboardCardVideoInputIssue(model: VideoModel | undefined, card: WorkbenchCard, run: WorkbenchRun) {
  if (!model) return "视频模型尚未加载";
  if (card.directorExecution && card.videoPrompt === card.directorExecution.sourceVideoPrompt
    && storyboardClipTiming(run, card, model).duration !== card.directorExecution.targetDurationSeconds) {
    return "导演分镜需要 " + card.directorExecution.targetDurationSeconds + " 秒，请匹配时长或修改本段时间线。";
  }
  const resolved = resolveStoryboardAutomaticVideoInputs(model, card);
  if (!resolved.isStoryboardImageWorkflow && resolved.issue) return resolved.issue;
  if (!resolved.isStoryboardImageWorkflow) {
    if (resolveStoryboardExecutionMode(run) !== "ordinary") return "当前模型只接收文字，请选择图生视频模型，或切换普通生成。";
    if (run.smartContinuity && (card.imageUrl || card.imageRef || card.imageRecordId))
      return "当前模型只接收文字，不会使用已有分镜图。请改选图生视频模型，或切换普通生成。";
  }
  if (resolved.usesStoryboardImage || resolved.requiresStoryboardImage) {
    if (card.imageReferenceState === "stale") return "参考已更换，请先重新生成分镜；旧图和旧视频仍保留。";
    if (!hasValidatedImage(card)) return isImageValidationPending(card) ? "正在加载/验证本段分镜图，验证完成后将自动解锁视频。" : imageAttemptNeedsResolution(card) ? "原分镜请求或费用尚未确认，请先查询原任务。" : "请先生成并加载本段分镜图。";
    const ratioIssue = storyboardImageRatioIssue(card, effectiveImageRatio(run), run.ratio, model);
    if (ratioIssue) return ratioIssue;
    if (resolved.requiresStoryboardImage && needsStoryboardBoardExport(card)) return "";
  }
  return resolved.issue;
}

async function mediaUrlToDataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`旧故事板读取失败（${response.status}）`);
  const blob = await response.blob();
  if (!blob.type.startsWith("image/")) throw new Error("旧故事板不是有效图片");
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("故事板转换失败"));
    reader.onerror = () => reject(new Error("故事板转换失败"));
    reader.readAsDataURL(blob);
  });
}

const DEFAULT_STORYBOARD_PROJECT_TITLE = "未命名分镜项目";
const DEFAULT_STORYBOARD_CARD_COUNT = 3;

function withStoryboardModelSelection(current: WorkbenchRun, nextImages: ImageModel[], nextVideos: VideoModel[], allowBlankRatioRecovery: boolean): WorkbenchRun {
  // A blank saved choice on an agent import means no exact match was available.
  // A catalog refresh must not silently substitute a different duration or input type.
  const preserveImport = current.id?.startsWith("storyboard-agent-");
  const imageModelId = preserveImport ? current.imageModelId : current.imageModelId
    || nextImages.find((model) => model.id === STRICT_GPT_IMAGE_PUBLIC_ID && !storyboardImageModelSelectionIssue(model) && supportedImageRatios(model).includes(effectiveImageRatio(current)))?.id
    || nextImages.find((model) => !storyboardImageModelSelectionIssue(model) && supportedImageRatios(model).includes(effectiveImageRatio(current)))?.id
    || "";
  const selectedImageModel = nextImages.find((model) => model.id === imageModelId);
  const imageResolution = effectiveImageResolution(selectedImageModel, current.imageResolution);
  const requestedVideoModelId = current.videoModelId || current.videoContract?.modelId;
  const videoModelId = preserveImport && !requestedVideoModelId ? "" : resolveStoryboardInitialVideoModelId(requestedVideoModelId, nextVideos);
  const selectedVideoModel = nextVideos.find((model) => model.id === videoModelId);
  const selectedContract = videoModelId === current.videoContract?.modelId ? current.videoContract : undefined;
  const requestedVideoResolution = selectedContract?.resolution || current.videoResolution;
  const requestedVideoDuration = selectedContract?.duration || current.videoDuration;
  const resolvedVideoSelection = selectedVideoModel && selectedVideoModel.generationReady !== false
    ? resolveStoryboardVideoSelection(selectedVideoModel, {
        ratio: selectedContract?.ratio || current.ratio,
        duration: requestedVideoDuration,
        resolution: requestedVideoResolution,
      })
    : null;
  const videoResolution = resolvedVideoSelection?.resolution || requestedVideoResolution;
  const videoDuration = preserveImport ? requestedVideoDuration : resolvedVideoSelection?.duration || requestedVideoDuration;
  // Older blank-workspace preferences saved only the video ratio. Recover a missing
  // image ratio only when that inherited ratio is invalid. Never rewrite a saved shot.
  const ratio = selectedContract?.ratio || current.ratio;
  const imageRatios = supportedImageRatios(selectedImageModel);
  const recoverImageRatio = selectedImageModel && !current.imageRatio && !imageRatios.includes(ratio)
    && imageRatios.length > 0 && allowBlankRatioRecovery && !current.videoContract
    && !hasStoryboardProjectContent(current) && !hasSubmittedWork(current);
  return {
    ...current,
    ratio,
    ...(recoverImageRatio ? { imageRatio: imageRatios[0] } : {}),
    imageModelId,
    imageResolution,
    videoModelId,
    videoResolution,
    videoDuration,
  };
}

function createRun(cardCount = DEFAULT_STORYBOARD_CARD_COUNT): WorkbenchRun {
  const now = Date.now();
  return {
    id: createId("storyboard-run"),
    createdAt: now,
    updatedAt: now,
    ratio: "16:9",
    imageResolution: "",
    videoResolution: "",
    videoDuration: 10,
    videoDurationMode: "auto",
    imageModelId: "",
    videoModelId: "",
    wardrobePlan: undefined,
    visualAssetPlan: { mode: "off", assets: [] },
    smartContinuity: false,
    cards: Array.from({ length: cardCount }, (_, index) => createCard(index + 1)),
    title: DEFAULT_STORYBOARD_PROJECT_TITLE,
  };
}

function hasStoryboardProjectContent(run: WorkbenchRun): boolean {
  return run.title !== DEFAULT_STORYBOARD_PROJECT_TITLE
    || run.cards.length !== DEFAULT_STORYBOARD_CARD_COUNT
    || Boolean(run.directorIntake || run.wardrobePlan || run.environmentGroups?.length || run.visualAssetPlan?.assets?.length
      || run.visualAssetWorkspace?.drafts?.length || run.visualAssetWorkspace?.candidates?.length)
    || run.cards.some(card => Boolean(card.narration || card.imagePrompt || card.videoPrompt
      || card.imageExactText || card.videoInputs || card.referenceImageUrls.length || card.visualAssetRefs?.length));
}

function normalizeVideoContract(value: unknown): WorkbenchVideoContract | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Partial<WorkbenchVideoContract>;
  const modelId = String(record.modelId || "").trim();
  const resolution = String(record.resolution || "").trim();
  const duration = Number(record.duration);
  if (!modelId || !resolution || !Number.isFinite(duration) || duration <= 0 || !isWorkbenchRatio(record.ratio)) {
    return undefined;
  }
  return { modelId, resolution, duration, ratio: record.ratio };
}

function normalizeLegacyImageError(value: unknown, recoveryPending: boolean) {
  const message = String(value || "").trim();
  if (!message) return undefined;
  if (/点击(?:立即)?恢复|恢复原图片|恢复图片/u.test(message)) {
    return recoveryPending
      ? "图片已生成，系统正在自动完成保存和展示。"
      : "本次图片任务已结束，请按当前状态重新提交。";
  }
  return message;
}

function storyboardProjectSnapshotMatches(run: WorkbenchRun, confirmed: string): boolean {
  if (!confirmed.startsWith(run.id + ":")) return false;
  try {
    return confirmed === run.id + ":" + JSON.stringify(createStoryboardPersistenceSnapshot(run));
  } catch {
    // Keep an oversized editable draft visible; saving reports validation errors.
    return false;
  }
}

// Only the source history entry can resume an explicit same-tab video handoff.
// A document reload releases this reference along with the unsaved text.
let videoHandoffSource: { entryId: string; owner: string; run: WorkbenchRun } | undefined;

function isUnsubmittedReferencePreflightFailure(card: Partial<WorkbenchCard>): boolean {
  if (card.imageStatus !== "failed" || card.videoStatus !== "idle"
    || card.imageRetryBlocked !== false || card.imageRecoveryReady !== false
    || !/^参考尚未落实或已失效：[^\r\n]+。请在视觉资产中确认图片；本次未提交生图$/u.test(String(card.imageError || ""))) return false;
  // Recover only the proven local preflight label. Any task, media, receipt,
  // billing or unrecognized legacy field keeps its original state, even 0/null.
  const inputFields = new Set([
    "id", "order", "sourceNumber", "label", "narration", "imagePrompt", "imageExactText", "imageTextLayoutEnabled", "imageAnnotationIssue",
    "videoPrompt", "referenceImageUrls", "visualAssetRefs", "visualAssetRefsMode", "visualAssetSelectionMode",
    "sceneId", "sceneZone", "styleLock", "sceneLock", "camera", "dynamicState", "capabilityGaps",
    "bottomPanelRole", "qualityChecks", "wardrobeChangeEvents",
    "imageStatus", "imageError", "imageRecoveryReady", "imageRetryBlocked", "videoStatus",
  ]);
  if (Object.entries(card).some(([key, value]) => value !== undefined && !inputFields.has(key))) return false;
  if (!Array.isArray(card.referenceImageUrls) || card.referenceImageUrls.length > 0) return false;
  if (!Array.isArray(card.visualAssetRefs) || card.visualAssetRefs.some((ref) =>
    !ref || typeof ref !== "object"
    || Object.entries(ref).some(([key, value]) => value !== undefined && !["assetId", "role", "referenceKinds"].includes(key))
  )) return false;
  return true;
}

function normalizeRun(value: unknown): WorkbenchRun | null {
  if (!value || typeof value !== "object") return null;
  const record = value as LegacyReview["run"];
  if (!record?.id) return null;
  const cards = Array.isArray(record.cards)
    ? record.cards
    : record.project?.segments?.map((segment, index) => ({
        id: createId("archive-shot"),
        order: Number(segment.order || index + 1),
        label: String(segment.label || ""),
        narration: String(segment.narration || ""),
        imagePrompt: String(segment.storyboardImagePrompt || ""),
        videoPrompt: String(segment.videoPrompt || ""),
        sceneId: typeof segment.sceneId === "string" ? segment.sceneId : undefined,
        sceneZone: typeof segment.sceneZone === "string" ? segment.sceneZone : undefined,
        styleLock: typeof segment.styleLock === "string" ? segment.styleLock : undefined,
        sceneLock: typeof segment.sceneLock === "string" ? segment.sceneLock : undefined,
        camera: typeof segment.camera === "string" ? segment.camera : undefined,
        dynamicState: Array.isArray(segment.dynamicState) ? segment.dynamicState.filter((item): item is string => typeof item === "string").slice(0, 16) : [],
        capabilityGaps: Array.isArray(segment.capabilityGaps) ? segment.capabilityGaps.filter((item): item is string => typeof item === "string").slice(0, 16) : [],
        referenceImageUrls: [],
        imageStatus: segment.imageStatus || "idle",
        imageUrl: segment.imageUrl,
        videoSourceImageUrl: typeof segment.videoSourceImageUrl === "string" ? segment.videoSourceImageUrl : undefined,
        imageError: segment.imageError,
        imageSubmittedAt: segment.imageSubmittedAt,
        videoStatus: segment.videoStatus || "idle",
        videoUrl: segment.videoUrl,
        videoError: segment.videoError,
        videoTaskId: segment.videoTaskId,
        videoTaskModelId: segment.videoTaskModelId,
        videoContentUrl: segment.videoContentUrl,
        videoProgress: segment.videoProgress,
        videoStartedAt: segment.videoStartedAt,
        videoLastCheckedAt: segment.videoLastCheckedAt,
        videoStatusDetail: segment.videoStatusDetail,
        videoPollFailures: segment.videoPollFailures,
        videoMonitoringPaused: segment.videoMonitoringPaused,
        videoLifecycle: segment.videoLifecycle,
        videoLifecycleError: segment.videoLifecycleError,
      })) || [];
  if (!cards.length) return null;
  const videoContract = normalizeVideoContract(record.videoContract);
  const videoModelId = String(record.videoModelId || videoContract?.modelId || "");
  const selectedContract = videoModelId === videoContract?.modelId ? videoContract : undefined;
  const submissionTimes = [
    Number(record.lastSubmittedAt),
    ...cards.flatMap((card) => [Number(card.imageSubmittedAt), Number(card.videoStartedAt)]),
  ].filter((value) => Number.isFinite(value) && value > 0);
  return {
    id: record.id,
    executionMode: resolveStoryboardExecutionMode(record as WorkbenchRun),
    smartContinuity: (record as WorkbenchRun).smartContinuity === true,
    chainRevision: (record as WorkbenchRun).chainRevision || 1,
    createdAt: Number(record.createdAt || Date.now()),
    updatedAt: Number(record.updatedAt || Date.now()),
    lastSubmittedAt: submissionTimes.length ? Math.max(...submissionTimes) : undefined,
    ratio: selectedContract?.ratio || (isWorkbenchRatio(record.ratio) ? record.ratio : "16:9"),
    ...(isWorkbenchRatio(record.imageRatio) ? { imageRatio: record.imageRatio } : {}),
    imageResolution: String(record.imageResolution || ""),
    videoResolution: selectedContract?.resolution || String(record.videoResolution || ""),
    videoDuration: selectedContract?.duration || Number(record.videoDuration) || 10,
    ...(record.videoDurationMode === "auto" || record.videoDurationMode === "manual" ? { videoDurationMode: record.videoDurationMode } : {}),
    imageModelId: String(record.imageModelId || ""),
    videoModelId,
    videoContract,
    draftImportNotice: typeof (record as Partial<WorkbenchRun>).draftImportNotice === "string" ? (record as Partial<WorkbenchRun>).draftImportNotice : undefined,
    highEnergyDirector: (record as Partial<WorkbenchRun>).highEnergyDirector === true ? true : undefined,
    directorIntake: record.directorIntake === undefined ? undefined : StoryboardDirectorIntakeStateSchema.parse(record.directorIntake),
    wardrobePlan: (() => {
      const candidate = (record as Partial<WorkbenchRun>).wardrobePlan;
      if (!candidate || typeof candidate !== "object") return undefined;
      const parsed = StoryboardWardrobePlanSchema.safeParse(candidate);
      return parsed.success ? parsed.data : undefined;
    })(),
    visualAssetWorkspace: normalizeStoryboardVisualAssetWorkspace(record.visualAssetWorkspace),
    environmentGroups: Array.isArray((record as Partial<WorkbenchRun>).environmentGroups)
      ? (record as Partial<WorkbenchRun>).environmentGroups!.slice(0, 24)
      : [],
    visualAssetPlan: record.visualAssetPlan && typeof record.visualAssetPlan === "object"
      ? record.visualAssetPlan as StoryboardVisualAssetPlan
      : { mode: "off", assets: [] },
    cards: cards.map((card, index) => ({
      ...card,
      imageStatus: isUnsubmittedReferencePreflightFailure(card) ? "idle" : card.imageStatus,
      order: index + 1,
      narration: String(card.narration || inferStoryboardNarration(card.label)),
      imageError: normalizeLegacyImageError(card.imageError, (card as Partial<WorkbenchCard>).imageRecoveryReady === true),
      referenceImageUrls: Array.isArray(card.referenceImageUrls) ? card.referenceImageUrls.slice(0, MAX_REFERENCES) : [],
        visualAssetRefs: Array.isArray((card as Partial<WorkbenchCard>).visualAssetRefs)
        ? (card as Partial<WorkbenchCard>).visualAssetRefs!.slice(0, 16)
        : [],
      visualAssetRefsMode: (card as Partial<WorkbenchCard>).visualAssetRefsMode === "explicit"
        || (typeof (card as Partial<WorkbenchCard>).visualAssetRefsMode !== "string" && Array.isArray((card as Partial<WorkbenchCard>).visualAssetRefs))
        ? "explicit" : "legacy",
      sceneId: typeof (card as Partial<WorkbenchCard>).sceneId === "string" ? (card as Partial<WorkbenchCard>).sceneId : undefined,
      sceneZone: typeof (card as Partial<WorkbenchCard>).sceneZone === "string" ? (card as Partial<WorkbenchCard>).sceneZone : undefined,
      styleLock: typeof (card as Partial<WorkbenchCard>).styleLock === "string" ? (card as Partial<WorkbenchCard>).styleLock : undefined,
      sceneLock: typeof (card as Partial<WorkbenchCard>).sceneLock === "string" ? (card as Partial<WorkbenchCard>).sceneLock : undefined,
      camera: typeof (card as Partial<WorkbenchCard>).camera === "string" ? (card as Partial<WorkbenchCard>).camera : undefined,
      dynamicState: Array.isArray((card as Partial<WorkbenchCard>).dynamicState) ? (card as Partial<WorkbenchCard>).dynamicState!.slice(0, 16) : [],
      capabilityGaps: Array.isArray((card as Partial<WorkbenchCard>).capabilityGaps) ? (card as Partial<WorkbenchCard>).capabilityGaps!.slice(0, 16) : [],
    })),
    title: String(record.title || record.project?.title || "历史分镜项目"),
  };
}

function hasSubmittedWork(run: WorkbenchRun) {
  return run.cards.some((card) => (
    card.imageStatus !== "idle"
    || card.videoStatus !== "idle"
    || Boolean(card.imageUrl || card.videoUrl || card.videoTaskId || card.videoContentUrl)
  ));
}

type HistoryVideoTask = {
  id?: string;
  taskIdExternal?: string;
  clientRequestId?: string;
  processingStage?: string;
  taskLabel?: string;
  modelId?: string;
  publicModelId?: string;
  modelName?: string;
  prompt?: string;
  firstFrameUrl?: string;
  thumbnailUrl?: string;
  deliveryState?: "saving" | "saved" | "failed" | "expired";
  retainedUntil?: string;
  mediaAvailable?: boolean;
  createdAt?: string;
  completedAt?: string;
  durationSeconds?: number;
  supportsRemoteCancel?: boolean;
  status?: string;
  videoUrl?: string;
  storageUrl?: string;
  resolution?: string;
  aspectRatio?: string;
  errorMessage?: string;
  batchId?: string;
  batchTopic?: string;
  cardIndex?: number;
  canRetry?: boolean;
  billingState?: string;
  priceCharged?: number;
  progress?: number;
  statusDetail?: string;
};

function matchStoryboardVideoTask(run: WorkbenchRun, card: WorkbenchCard, tasks: HistoryVideoTask[]) {
  if (card.videoTaskId) {
    const internal = tasks.find(task => task.id === card.videoTaskId);
    const matches = internal ? [internal] : tasks.filter(task => task.taskIdExternal === card.videoTaskId);
    const compatible = matches.filter(task => !task.clientRequestId || !card.videoClientRequestId
      || task.clientRequestId === card.videoClientRequestId);
    return compatible.length === 1 ? compatible[0] : undefined;
  }
  // A new request can still be waiting for its receipt when an older attempt
  // for the same shot arrives. Only legacy rows lack both stable identifiers.
  const matches = card.videoClientRequestId
    ? tasks.filter(task => task.clientRequestId === card.videoClientRequestId)
    : tasks.filter(task => !task.clientRequestId && task.batchId === run.id && Number(task.cardIndex) === card.order);
  return matches.length === 1 ? matches[0] : undefined;
}

function hydrateRunVideoTasks(run: WorkbenchRun, tasks: HistoryVideoTask[]): WorkbenchRun {
  let changed = false;
  const cards = run.cards.map((card) => {
    const task = matchStoryboardVideoTask(run, card, tasks);
    if (!task) return card;
    const nextStatus = normalizeRemoteVideoStatus(task.status);
    if (["done", "cancelled", "failed"].includes(card.videoStatus)
      && (nextStatus === "running" || nextStatus === "queued")) return card;
    const unavailable = nextStatus === "done" && task.mediaAvailable === false;
    const unavailableMessage = task.errorMessage || "视频已生成，当前素材不可播放";
    const ready = nextStatus === "done" && !unavailable && Boolean(task.videoUrl);
    const next: WorkbenchCard = {
      ...card,
      videoTaskId: card.videoTaskId || task.id || task.taskIdExternal,
      videoTaskModelId: task.publicModelId || card.videoTaskModelId || task.modelId,
      videoTaskModelName: task.modelName || card.videoTaskModelName,
      videoTaskDuration: Number(task.durationSeconds) > 0 ? Number(task.durationSeconds) : card.videoTaskDuration,
      videoSupportsRemoteCancel: typeof task.supportsRemoteCancel === "boolean" ? task.supportsRemoteCancel : card.videoSupportsRemoteCancel,
      videoUrl: unavailable ? undefined : task.videoUrl || card.videoUrl,
      videoContentUrl: unavailable ? undefined : card.videoContentUrl,
      videoError: unavailable ? unavailableMessage : ready ? undefined : nextStatus === "failed" ? task.errorMessage || card.videoError : card.videoError,
      videoStatusDetail: unavailable ? unavailableMessage : ready ? "生成成功，播放地址已同步" : task.statusDetail || card.videoStatusDetail,
      videoProgress: nextStatus === "done" ? 100 : nextStatus === "running" ? task.progress ?? card.videoProgress : undefined,
      videoStatus: nextStatus === "unknown" ? card.videoStatus : nextStatus,
      videoMonitoringPaused: ["done", "failed", "cancelled"].includes(nextStatus)
        ? undefined
        : card.videoMonitoringPaused,
      videoRetryable: typeof task.canRetry === "boolean" ? task.canRetry : card.videoRetryable,
      videoBillingState: task.billingState || card.videoBillingState,
      videoPriceCharged: confirmedVideoCharge(task.priceCharged) ?? card.videoPriceCharged,
    };
    if (next.videoTaskId !== card.videoTaskId || next.videoUrl !== card.videoUrl || next.videoStatus !== card.videoStatus
      || next.videoContentUrl !== card.videoContentUrl || next.videoError !== card.videoError
      || next.videoStatusDetail !== card.videoStatusDetail || next.videoProgress !== card.videoProgress
      || next.videoTaskModelId !== card.videoTaskModelId || next.videoTaskModelName !== card.videoTaskModelName
      || next.videoTaskDuration !== card.videoTaskDuration || next.videoSupportsRemoteCancel !== card.videoSupportsRemoteCancel
      || next.videoMonitoringPaused !== card.videoMonitoringPaused
      || next.videoRetryable !== card.videoRetryable || next.videoBillingState !== card.videoBillingState
      || next.videoPriceCharged !== card.videoPriceCharged) changed = true;
    return next;
  });
  return changed ? { ...run, cards, updatedAt: Date.now() } : run;
}

function statusText(status: TaskStatus) {
  if (status === "queued") return "排队中";
  if (status === "running") return "生成中";
  if (status === "done") return "已完成";
  if (status === "failed") return "失败";
  if (status === "cancelled") return "已终止";
  return "待配置";
}

function cardStatus(card: WorkbenchCard): { label: string; status: TaskStatus } {
  if (isActiveVideoStatus(card.videoStatus) && storyboardBillingReview(card.videoBillingState)) return { label: "账单待确认", status: card.videoStatus };
  if (card.videoMonitoringPaused && isActiveVideoStatus(card.videoStatus)) return { label: "已暂停查询", status: card.videoStatus };
  if (card.videoStatus === "running" || card.videoStatus === "queued") return { label: card.videoStatus === "queued" ? "视频排队中" : "视频生成中", status: card.videoStatus };
  if (card.videoStatus === "done") return { label: "视频完成", status: "done" };
  if (card.videoStatus === "failed") return { label: "视频失败", status: "failed" };
  if (card.videoStatus === "cancelled") return { label: "视频已终止", status: "cancelled" };
  if (card.imageStatus === "cancelled") return { label: "生图已终止", status: "cancelled" };
  if (card.imageWaitStopped && (card.imageStatus === "running" || card.imageStatus === "queued"))
    return { label: "已暂停查看", status: "running" };
  if (card.imageStatus === "running" || card.imageStatus === "queued") return { label: card.imageStatus === "queued" ? "生图排队中" : "生图中", status: card.imageStatus };
  if (isUnavailableCompletedInlineImage(card)) return { label: "已完成·临时图片不可恢复", status: "done" };
  const unavailable = storyboardImageUnavailablePresentation(card);
  if (unavailable) return { label: unavailable.label, status: "done" };
  if (card.imageRecoveryReady) return { label: "正在保存图片", status: "running" };
  if (card.imageRetryBlocked) return { label: "图片结果待确认", status: "failed" };
  if (card.imageStatus === "done") return { label: "图片完成", status: "done" };
  if (card.imageStatus === "failed") return { label: "生图失败", status: "failed" };
  return { label: "待配置", status: "idle" };
}

function publicModelName(model: { name?: string; display_name?: string }) {
  return String(model.display_name || model.name || "通用模型").trim() || "通用模型";
}

function isStoryboardVideoModel(model: VideoModel) {
  const surfaces = new Set(model.workspaceSurfaces.map((value) => value.trim().toLowerCase()));
  const identity = `${model.displayName || ""} ${model.name || ""}`.toLowerCase();
  const isDigitalHuman = surfaces.has("digital-human")
    || /数字人|口播|口型|对口型|lip[\s_-]*sync|talking[\s_-]*head/u.test(identity);
  return !isDigitalHuman
    && (surfaces.has("storyboard") || surfaces.has("ai-video"))
    && model.supportsImageInput
    && model.maxDuration > 0;
}

function modelChannelCode(model: { displayName?: string; name?: string; variantLabel?: string }) {
  const label = String(model.variantLabel || "").trim().toUpperCase();
  // The public catalog owns variant identity. Provider names cannot override it.
  if (label === "L") return "";
  if (/^[A-Z][A-Z0-9]*$/u.test(label)) return label;
  return "";
}

// Benchmark pattern: the title carries series + version + one differentiator.
// Resolution is kept only when the model has no mode keyword, otherwise the
// mode wins and the resolution stays on the meta line.
const VIDEO_MODEL_TITLE_NOISE = /^(?:\d+\s*秒|\d+\s*[–—-]\s*\d+\s*秒|固定\s*\d+\s*秒|Flow\s*\d+|分组\s*\d+|企业渠道\s*\d+)$/u;
const VIDEO_MODEL_TITLE_SPEC = /^(?:\d{3,4}\s*[pP](?:\s*\/\s*\d{3,4}\s*[pP])?|[1248]\s*[kK])$/u;
const VIDEO_MODEL_TITLE_MODE = /多图|参考|首尾帧|文生视频|图生视频|全能|Token|企业|数字人|音频/iu;

function compactVideoModelName(model: VideoModel, hideResolution = false) {
  const publicName = publicModelName(model);
  if (/\bveo\s*3\.1\b/iu.test(publicName)) {
    const edition = /\bFast\b/iu.test(publicName) ? "Fast"
      : /\bLite\b/iu.test(publicName) ? "Lite"
      : /质量/u.test(publicName) ? "质量" : "";
    // Keep publicly stated optional-frame semantics; requirements alone cannot
    // distinguish optional tail frames from ordinary multi-image references.
    const mode = /首帧[，,、\s]*尾帧可选/u.test(publicName) ? "首帧，尾帧可选"
      : model.requiresFirstFrame && model.requiresLastFrame ? "首尾帧"
      : model.workflowInputMode === "text" ? "文生视频"
      : model.requiresFirstFrame || /·\s*图生视频(?:\s*·|$)/u.test(publicName) ? "图生视频"
      : model.workflowInputMode === "multi_image" && model.maxReferenceImages > 1 ? "多图参考"
      : model.requiresImage ? "图生视频"
      : model.workflowInputMode === "flexible_image" ? "文/图生视频" : "";
    return ["Veo 3.1", edition, mode].filter(Boolean).join(" · ");
  }
  if (model.durationMode === "fixed" && /\bOmni\s*Flash\b/iu.test(publicName) && /\d+\s*秒/u.test(publicName)) return publicName;
  const base = compactPublicVideoModelName(publicName);
  const segments = base.split("·").map((segment) => segment.trim()).filter(Boolean);
  const hasMode = segments.slice(1).some((segment) => VIDEO_MODEL_TITLE_MODE.test(segment));
  const kept = segments.filter((segment, index) => {
    if (index === 0) return true;
    if (VIDEO_MODEL_TITLE_NOISE.test(segment)) return false;
    if (VIDEO_MODEL_TITLE_SPEC.test(segment)) return !hideResolution && !hasMode;
    return true;
  });
  return kept.join(" · ")
    .replace(/Grok\s+Imagine\s+Video/iu, "Grok Video")
    .replace(/Grok\s+Imagine/iu, "Grok")
    .replace(/\s{2,}/gu, " ")
    .trim() || "视频模型";
}

function videoModelNeedsReference(model: VideoModel) {
  return model.requiresImage;
}

function storyboardImageModelName(model: ImageModel, withChannel = true) {
  const publicName = publicModelName(model).replace(/\s+/gu, " ").trim();
  const compactName = publicName.split("·", 1)[0]?.trim()
    .replace(/\s*[（(][^）)]*[）)]\s*$/u, "")
    .trim() || "通用生图模型";
  const channelCode = modelChannelCode(model);
  return withChannel && channelCode ? `${compactName} · 渠道${channelCode}` : compactName;
}

function storyboardImageRatioIssue(card: WorkbenchCard, imageRatio: WorkbenchRatio, videoRatio: WorkbenchRatio = imageRatio, model?: VideoModel) {
  const generatedRatio = card.imageRequestSnapshot?.aspectRatio || imageRatio;
  if (hasValidatedImage(card) && card.imageWidth && card.imageHeight
    && !imageDimensionsMatchAspectRatio(card.imageWidth, card.imageHeight, generatedRatio)) {
    return `实际图片 ${card.imageWidth}×${card.imageHeight} 与生成比例 ${generatedRatio} 不一致；请重新生图后再提交视频`;
  }
  if (!hasValidatedImage(card) || generatedRatio === videoRatio || allowsIndependentReferenceRatio(model)
    || resolveAiVideoInputAspectRatio(model, videoRatio, { imageUrl: card.imageUrl }) === "adaptive") return "";
  return `当前故事板为 ${generatedRatio}，所选视频模型要求参考图与视频 ${videoRatio} 同比例；请选择兼容模型或重新生图`;
}

function triggerDownload(targetUrl: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = targetUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function effectiveVideoDuration(model?: VideoModel, requested?: number) {
  const capabilities = getVideoDurationCapabilities(model);
  return coerceVideoTargetDuration(model, Number(requested) || capabilities.defaultDuration);
}

function videoDurationOptions(model?: VideoModel) {
  return getVideoTargetDurationOptions(model);
}

function effectiveVideoResolution(model?: VideoModel, requested = "") {
  return resolveStoryboardVideoResolution(model, requested);
}

function preferredStoryboardImageResolution(model?: ImageModel) {
  const capabilities = getImageModelCapabilities(model);
  return capabilities.defaultResolution;
}

function storyboardImagePrice(model: ImageModel | null | undefined, resolution: string, referenceCount = 0) {
  return resolveImageResolutionPrice({
    selling_price: model?.selling_price,
    api_protocol_config: {
      resolution_prices: model?.resolution_prices,
      reference_image_unit_price: model?.referenceImageUnitPrice ?? 0,
    },
  }, resolution, "selling", referenceCount);
}

function effectiveImageResolution(model?: ImageModel, requested = "") {
  const capabilities = getImageModelCapabilities(model);
  return capabilities.resolutionOptions.find((value) => value === requested) || preferredStoryboardImageResolution(model);
}

function effectiveVideoCharge(model?: VideoModel, requested = "", duration?: number) {
  if (!model) return 0;
  if (model.billingUnit === "token") return Number.NaN;
  if (model.explicitlyFree) return 0;
  const charge = resolveVideoCharge(model, requested, effectiveVideoDuration(model, duration)).publicPrice;
  return videoChargeInMinorUnits(charge) / 100;
}

function unitPriceLabel(ready: boolean, price: number, unit: string) {
  return ready && Number.isFinite(price) && price >= 0
    ? `¥${price.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}/${unit}` : "价格待配置";
}

function videoResolutionDisplayLabel(model: VideoModel | undefined, resolution: string) {
  if (model?.generationReady === false) return "";
  return model?.resolutionLabels?.[resolution] || resolution || "模型默认画质";
}

function submittedVideoPrompt(prompt: string, model?: VideoModel, requestedDuration?: number) {
  const duration = effectiveVideoDuration(model, requestedDuration);
  return buildStoryboardVideoPrompt({ prompt, duration });
}

export function StoryboardWorkbench({ view = "workbench", historyPage = false, compactEditor = false }: { view?: "workbench" | "visual-assets"; historyPage?: boolean; compactEditor?: boolean }) {
  const params = useSearchParams();
  const requestedProjectId = params.get("projectId")?.trim() || "";
  const requestedSlotId = params.get("slotId")?.trim() || "";
  const { state } = useApp();
  const identity = resolveWorkbenchIdentity(state.auth);
  if (!identity) return <div><SubPageHeader title="分镜工作台" subtitle="请先登录后查看自己的草稿和历史" /><p role="status" className="p-6 text-sm text-[var(--muted-foreground)]">正在确认登录状态；如未登录，请先登录。</p></div>;
  return <UserStoryboardWorkbench
    key={view === "workbench" ? `${identity.userId}:${identity.token}:workbench:${requestedProjectId}` : `${identity.userId}:${identity.token}:${view}:${requestedProjectId}:${requestedSlotId}`}
    identity={identity}
    view={view}
    historyPage={historyPage}
    compactEditor={compactEditor}
    requestedProjectId={requestedProjectId}
    requestedSlotId={requestedSlotId}
    showAdminModelIds={false}
  />;
}

function UserStoryboardWorkbench({
  identity,
  showAdminModelIds,
  view,
  historyPage,
  compactEditor,
  requestedProjectId: requestedEntryProjectId,
  requestedSlotId,
}: {
  identity: WorkbenchIdentity;
  showAdminModelIds: boolean;
  view: "workbench" | "visual-assets";
  historyPage: boolean;
  compactEditor: boolean;
  requestedProjectId: string;
  requestedSlotId: string;
}) {
  const [freshWorkspace, setFreshWorkspace] = useState(false);
  const requestedProjectId = freshWorkspace ? "" : requestedEntryProjectId;
  const { token, userId } = identity;
  const channelPausesRef = useRef(new Map<string, ChannelPause>());
  const [channelPauses, setChannelPauses] = useState(channelPausesRef.current);
  const updateVideoChannel = useCallback((modelId: string, reply: Parameters<typeof nextChannelPause>[1], accepted: boolean, startedAt: number) => {
    const current = channelPausesRef.current.get(modelId);
    const next = nextChannelPause(current, reply, accepted, startedAt, Date.now());
    if (current === next) return;
    const updated = new Map(channelPausesRef.current);
    if (next) updated.set(modelId, next);
    else updated.delete(modelId);
    channelPausesRef.current = updated;
    setChannelPauses(updated);
  }, []);
  useEffect(() => {
    channelPausesRef.current = new Map();
    setChannelPauses(channelPausesRef.current);
  }, [userId, token]);
  useEffect(() => {
    if (!channelPauses.size) return;
    const expiry = Math.min(...Array.from(channelPauses.values(), pause => pause.until));
    const timer = window.setTimeout(() => {
      const now = Date.now();
      channelPausesRef.current = new Map([...channelPausesRef.current].filter(([, pause]) => pause.until > now));
      setChannelPauses(channelPausesRef.current);
    }, Math.max(1, expiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [channelPauses]);
  const initialReferenceBlockedRef = useRef(new Set<string>());
  const initialReferenceAdoptionRef = useRef(false);
  const [tokenChargeConsent, setTokenChargeConsent] = useState<{ modelId: string; priceVersion: string; amount: string } | null>(null);
  const tokenChargeConsentRef = useRef(tokenChargeConsent);
  tokenChargeConsentRef.current = tokenChargeConsent;
  const router = useRouter();
  const referenceOnly = view === "visual-assets" && !requestedProjectId;
  const referenceContextRef = useRef<ReferenceWorkspace | null>(null);
  const restoredReferenceContextsRef = useRef(new WeakMap<WorkbenchRun, ReferenceWorkspace>());
  const [projectContext, setProjectContext] = useState<"loading" | "ready" | "error" | "browse">(requestedProjectId || referenceOnly || view === "workbench" ? "loading" : "ready");
  const contextReadyRef = useRef(false);
  const [projectContextError, setProjectContextError] = useState("");
  const [navigating, setNavigating] = useState(false);
  const navigationRef = useRef(false);
  const recoveryKeyRef = useRef("");
  const lastRecoveryWriteRef = useRef("");
  const [localRunChoices, setLocalRunChoices] = useState<LocalRunChoice[]>([]);
  const [localRunStatus, setLocalRunStatus] = useState<"empty" | "stored" | "error">("empty");
  const initialProjectIdRef = useRef(requestedProjectId);
  const initialRecoveryRef = useRef<{ run: WorkbenchRun; baseContentFingerprint: string } | null>(null);
  const [recoveryProjectId, setRecoveryProjectId] = useState("");
  const [projectRestoreAttempt, setProjectRestoreAttempt] = useState(0);
  const [recoveryConflictDraft, setRecoveryConflictDraft] = useState<WorkbenchRun | null>(null);
  const [recoveryExtraDraft, setRecoveryExtraDraft] = useState<WorkbenchRun | null>(null);
  const [savedRecoveryDrafts, setSavedRecoveryDrafts] = useState<Array<{ key: string; run: WorkbenchRun }>>([]);
  const [canDiscardRecovery, setCanDiscardRecovery] = useState(false);
  const projectRestoreGenerationRef = useRef(0);
  const workspaceGenerationRef = useRef(0);
  const discardedRecoveryRunIdsRef = useRef(new Set<string>());
  const previousHistoryPageRef = useRef(historyPage);
  const explicitHistorySelectionRef = useRef(false);
  const recoveryOverwriteBlockedRef = useRef(false);
  const projectToRestore = requestedProjectId || recoveryProjectId;
  const confirmedRecoveryBaseRef = useRef("");
  const [recoveryReadReady, setRecoveryReadReady] = useState(false);
  const cloud = useStoryboardProjects<WorkbenchRun>(userId, token);
  const lastProjectSaveAtRef = useRef(new Map<string, number>());
  const projectAutosaveRef = useRef<{ timer: number; runId: string; owner: string; dueAt: number } | null>(null);
  const [confirmedProjectSnapshot, setConfirmedProjectSnapshot] = useState("");
  const cloudReady = cloud.ready;
  const [run, setRun] = useState<WorkbenchRun>(() => {
    const base = createRun();
    if (view !== "workbench" || requestedEntryProjectId || historyPage || typeof window === "undefined") return base;
    if (videoHandoffSource?.entryId && window.history.state?.storyboardReturnId === videoHandoffSource.entryId
      && videoHandoffSource.owner === userId + "\0" + token) return videoHandoffSource.run;
    return { ...base, ...readStoryboardPreferences(userId) };
  });
  const { dispatch: updateApp } = useApp();
  const walletReceipts = useMemo(() => storyboardWalletReceipts(run.cards), [run.cards]);
  const lastWalletReceipts = useRef(walletReceipts);
  useEffect(() => {
    if (lastWalletReceipts.current === walletReceipts) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const balance = await readStoryboardCash(userId, token, controller.signal);
      if (controller.signal.aborted || balance === undefined) return;
      lastWalletReceipts.current = walletReceipts;
      updateApp({ type: "SET_CASH_BALANCE", payload: balance });
    }, 150);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [walletReceipts, userId, token, updateApp]);
  const [addedCardId, setAddedCardId] = useState<string | null>(null);
  useEffect(() => {
    if (!addedCardId || !compactEditor) return;
    const reset = window.setTimeout(() => setAddedCardId(value => value === addedCardId ? null : value), 400);
    return () => window.clearTimeout(reset);
  }, [addedCardId, compactEditor]);
  const [referenceDisplayMode, setReferenceDisplayMode] = useState<"normal" | "reference" | "chained">("normal");
  const referenceDisplayContextRef = useRef("");
  const referenceUploadOperationRef = useRef<string | null>(null);
  const [referenceUploadPending, setReferenceUploadPending] = useState<ReferenceUploadPending[]>([]);
  const referenceUploadPendingRef = useRef<ReferenceUploadPending[]>([]);
  const [history, setHistory] = useState<WorkbenchRun[]>([]);
  const [imageModels, setImageModels] = useState<ImageModel[]>([]);
  const [videoModels, setVideoModels] = useState<VideoModel[]>([]);
  const [imageModelCatalogState, setImageModelCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [videoModelCatalogState, setVideoModelCatalogState] = useState<"loading" | "ready" | "error">("loading");
  const [modelCatalogReloadKey, setModelCatalogReloadKey] = useState(0);
  const [batchMode, setBatchMode] = useState<BatchMode>("");
  const [unsentVideos, setUnsentVideos] = useState(0);
  const [videoBatchOutcome, setVideoBatchOutcome] = useState<{ workspaceGeneration: number; runId: string; owner: string; cardIds: string[]; pause?: string } | null>(null);
  const [imageBatchOutcome, setImageBatchOutcome] = useState<{ workspaceGeneration: number; runId: string; owner: string; cardIds: string[] } | null>(null);
  const batchAuthorizationRef = useRef<StoryboardBatchAuthorization | null>(null);
  const continuousAuthorizationRef = useRef<ContinuousProductionAuthorization | null>(null);
  const continuousBusyRef = useRef(false);
  const chainAuthorizationRef = useRef<{ runId: string; fingerprint: string; owner: string; price: number; referenceUnitPrice: number } | null>(null);
  const chainBusyRef = useRef(false);
  const chainStartBusyRef = useRef(false);
  const chainAnchorSavingRef = useRef(false);
  const [chainStatus, setChainStatus] = useState<"idle" | "running" | "waiting" | "stopped" | "done">("idle");
  const [continuousStatus, setContinuousStatus] = useState<ContinuousProductionStatus>("idle");
  const [continuousMessage, setContinuousMessage] = useState("");
  const videoBatchPreflightRef = useRef(false);
  const [notice, setNotice] = useState("");
  const [removedShot, setRemovedShot] = useState<{
    projectId: string; userId: string; card: WorkbenchCard; rest: string[];
  } | null>(null);
  useEffect(() => {
    if (!removedShot) return;
    const timer = window.setTimeout(() => setRemovedShot(null), 8000);
    return () => window.clearTimeout(timer);
  }, [removedShot]);
  const [storageReady, setStorageReady] = useState(false);
  useUnsavedWorkWarning(storageReady && projectContext === "ready" && Boolean(confirmedProjectSnapshot) && !storyboardProjectSnapshotMatches(run, confirmedProjectSnapshot));
  const [historyNavigationIssue, setHistoryNavigationIssue] = useState<{ open: boolean } | null>(null);
  const historyNavigationTimerRef = useRef<number | null>(null);
  const historyOpen = historyPage;
  const [namedProjectId, setNamedProjectId] = useState("");
  const historyParams = useSearchParams();
  const [historyIntent, setHistoryIntent] = useState<HistoryIntent | undefined>(() => {
    const kind = historyParams.get("historyAction");
    if (!requestedProjectId || (kind !== "image" && kind !== "video")) return;
    return { kind, cardId: historyParams.get("historyTarget") || undefined };
  });
  const [drawerOpen, setDrawerOpen] = useState(Boolean(historyIntent));
  const [historySubmitting, setHistorySubmitting] = useState(false);
  const historySubmittingRef = useRef(false);
  const [historyFeedback, setHistoryFeedback] = useState(false);
  useEffect(() => {
    if (!historyIntent) return;
    // Restoring a project can open a quote, never authorize a submission.
    const url = new URL(window.location.href);
    url.searchParams.delete("historyAction");
    url.searchParams.delete("historyTarget");
    window.history.replaceState(window.history.state, "", url);
  }, [historyIntent]);
  const [locateTarget, setLocateTarget] = useState<"project" | { cardId: string } | null>(() => {
    const cardId = historyParams.get("historyCard");
    return cardId ? { cardId } : historyParams.get("historyFocus") === "project" ? "project" : null;
  });
  useEffect(() => {
    if (!locateTarget || historyPage || drawerOpen || !storageReady || projectContext !== "ready") return;
    if (requestedProjectId && requestedProjectId !== run.id) return;
    // Resolve against the loaded document, not the potentially stale history summary.
    const timer = window.setTimeout(() => {
      setLocateTarget(null);
      const cards = runRef.current.cards;
      const visible = cards.filter(card => !card.removedFromEditor);
      const target = locateTarget === "project"
        ? visible.find(c => isActiveVideoStatus(c.videoStatus) || ["queued", "running"].includes(c.imageStatus))
          ?? visible.find(hasHistoryContent) ?? visible[0] ?? cards[0]
        : cards.find(card => card.id === locateTarget.cardId);
      const url = new URL(window.location.href);
      if (url.searchParams.has("historyCard") || url.searchParams.has("historyFocus")) {
        url.searchParams.delete("historyCard");
        url.searchParams.delete("historyFocus");
        window.history.replaceState(window.history.state, "", url);
      }
      if (!target && locateTarget === "project") return;
      const article = target && document.getElementById((target.removedFromEditor ? "sbw-restore-" : "sbw-card-") + target.id);
      if (!article) { setNotice("这个分段已不在项目中，请核对最新编排。"); return; }
      // The sticky toolbar can wrap. offsetHeight uses the same CSS pixels as the scroll margin.
      const toolbar = article.closest(".sbw-workspace")?.querySelector<HTMLElement>(".sbw-global-toolbar");
      const inset = toolbar && getComputedStyle(toolbar).position === "sticky" ? toolbar.offsetHeight : 0;
      article.style.scrollMarginBlockStart = (inset + 12) + "px";
      article.scrollIntoView({ block: "start", inline: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (target.removedFromEditor) {
        article.focus({ preventScroll: true });
        setNotice("该分段已移出工作台，可选择恢复分段。");
      } else article.querySelector<HTMLButtonElement>(".sbw-card-details")?.focus({ preventScroll: true });
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        article.animate([{ boxShadow: "0 0 0 2px #87878f" }, { boxShadow: "0 0 0 2px transparent" }], { duration: 1550 });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [drawerOpen, historyPage, locateTarget, projectContext, requestedProjectId, run.id, storageReady]);
  useEffect(() => {
    if (historyNavigationTimerRef.current !== null) window.clearTimeout(historyNavigationTimerRef.current);
    historyNavigationTimerRef.current = null;
    setHistoryNavigationIssue(null);
    return () => {
      if (historyNavigationTimerRef.current !== null) window.clearTimeout(historyNavigationTimerRef.current);
      historyNavigationTimerRef.current = null;
    };
  }, [historyPage]);
  const setHistoryOpen = (open: boolean) => {
    const projectId = requestedProjectId;
    const destinationPath = `/storyboard-workbench${open ? "/history" : ""}`;
    const destination = `${destinationPath}${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`;
    if (historyNavigationTimerRef.current !== null) window.clearTimeout(historyNavigationTimerRef.current);
    setHistoryNavigationIssue(null);
    try {
      router.push(destination, { scroll: false });
      // Never hard-navigate: doing so unloads unsaved drafts and running tasks.
      // If the SPA transition stalls, leave the workspace intact and allow retry.
      historyNavigationTimerRef.current = window.setTimeout(() => {
        historyNavigationTimerRef.current = null;
        if (window.location.pathname !== destinationPath) setHistoryNavigationIssue({ open });
      }, 3_000);
    } catch {
      setHistoryNavigationIssue({ open });
    }
  };
  const [videoHistoryTasks, setVideoHistoryTasks] = useState<HistoryVideoTask[]>([]);
  const [videoHistoryLoading, setVideoHistoryLoading] = useState(false);
  const [videoHistoryError, setVideoHistoryError] = useState("");
  const [, setVideoHistoryNextOffset] = useState<number | null>(null);
  const videoHistoryAbortRef = useRef<AbortController | null>(null);
  const videoHistorySequenceRef = useRef(0);
  const videoHistoryWindowRef = useRef(100);
  const videoHistoryIdentityRef = useRef("");
  videoHistoryIdentityRef.current = `${userId}\0${token}`;
  const [imageFailureHistory, setImageFailureHistory] = useState<StoryboardImageFailureRecord[]>([]);
  const [imageFailureHistoryLoading, setImageFailureHistoryLoading] = useState(false);
  const [imageFailureHistoryError, setImageFailureHistoryError] = useState("");
  const [imageFailureHistoryNextPage, setImageFailureHistoryNextPage] = useState<number | null>(null);
  const [previewMedia, setPreviewMedia] = useState<PreviewMedia | null>(null);
  const [uploadingCardId, setUploadingCardId] = useState("");
  const visibleReferenceChoicesRef = useRef<{ owner: string; projectId: string; ids: Record<string, string> } | null>(null);
  const rememberVisibleReferenceChoices = useCallback((projectId: string, ids: Record<string, string>) => {
    visibleReferenceChoicesRef.current = { owner: userId + "\0" + token, projectId, ids };
  }, [userId, token]);
  const [visualAssetLoading, setVisualAssetLoading] = useState(false);
  const [visualAssetError, setVisualAssetError] = useState("");
  const [visualAssetCandidates, setVisualAssetCandidates] = useState<OwnedVisualAsset[]>([]);
  const [resolvedVisualAssetPlan, setResolvedVisualAssetPlan] = useState<{ projectId: string; plan: StoryboardVisualAssetPlan; urls: VisualAssetUrl[] } | null>(null);
  const [presetAssets, setPresetAssets] = useState<DrawerVisualAsset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const visualAssetBatchRef = useRef<VisualAssetBatchAuthorization | null>(null);
  const [visualAssetGenerating, setVisualAssetGenerating] = useState(false);
  const [visualAssetSaving, setVisualAssetSaving] = useState(false);
  const [visualAssetRecoveryRevision, setVisualAssetRecoveryRevision] = useState(0);
  const visualAssetMutationRef = useRef(false);
  const visualAssetGenerationRef = useRef<boolean | symbol>(false);
  const [allAssetAttempts, setPendingAssetAttempts] = useState<StoryboardAssetAttempt[]>([]);
  const pendingAssetAttempts = useMemo(() => allAssetAttempts.filter(item =>
    (item.projectId || item.referenceSessionId) === run.id), [allAssetAttempts, run.id]);
  const explicitlyExportedAssetsRef = useRef(new Map<string, DrawerVisualAsset>());
  const [visualAssetNextOffset, setVisualAssetNextOffset] = useState<number | null>(null);
  const waitTimings = useMemo(() => storyboardTimings(run.cards, videoHistoryTasks), [run.cards, videoHistoryTasks]);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [generalScriptHandoff, setGeneralScriptHandoff] = useState<GeneralScriptHandoffPanelState>({ status: "hidden" });
  const [generalScriptImportedRunId, setGeneralScriptImportedRunId] = useState("");
  const [agentHandoff, setAgentHandoff] = useState<AgentHandoffPanelState>({ status: "hidden" });
  const agentHandoffConsumedRef = useRef(false);
  const agentImportBusyRef = useRef(false);
  const autoHandoff = historyParams.get("entry") === "agent" && historyParams.get("handoff") === "storyboard"
    && historyParams.get("autoImport") === "1" && !requestedProjectId && !historyPage;
  const [importReleased, setImportReleased] = useState(false);
  const [slowImport, setSlowImport] = useState(false);
  const manualImportOnly = useRef(false);
  useEffect(() => {
    if (!autoHandoff) {
      manualImportOnly.current = false;
      setImportReleased(false);
      setSlowImport(false);
      return;
    }
    // A slow catalog may leave the user in manual mode. Never let a late
    // catalog auto-import over that editor, or reveal it midway through a save.
    const timer = window.setTimeout(() => {
      setSlowImport(true);
      if (agentImportBusyRef.current) return;
      manualImportOnly.current = true;
      setImportReleased(true);
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [autoHandoff]);
  const waitingForHandoff = autoHandoff && !freshWorkspace && projectContext !== "error" &&
    (agentHandoff.status === "imported" || (!importReleased &&
      (agentHandoff.status === "hidden" || agentHandoff.status === "ready")));
  // A temporary model restriction must not become the project's preferred format.
  const imagePreference = useRef<{ id: string; ratio: WorkbenchRatio } | null>(null);
  const videoPreference = useRef<{ id: string; ratio: WorkbenchRatio; duration: number } | null>(null);
  const automaticAgentImportRef = useRef("");
  const runRef = useRef(run);
  const historyRef = useRef(history);
  const imageModelsRef = useRef<ImageModel[]>([]);
  const videoModelsRef = useRef<VideoModel[]>([]);
  const pollingTasksRef = useRef(new Set<string>());
  const videoPollControllersRef = useRef(new Map<string, AbortController>());
  const h3LifecyclePollControllersRef = useRef(new Map<string, AbortController>());
  const videoSubmissionControllersRef = useRef(new Map<string, AbortController>());
  const videoRequestReconciliationsRef = useRef(new Set<string>());

  const copyAdminModelId = useCallback(async (modelId: string) => {
    try {
      await navigator.clipboard.writeText(modelId);
      setNotice(`模型 ID 已复制：${modelId}`);
    } catch {
      setNotice(`复制失败，请手动复制模型 ID：${modelId}`);
    }
  }, []);
  const validatingImagesRef = useRef(new Set<string>());
  const hydratingStoredImagesRef = useRef(new Set<string>());
  const hydratedStoredImageKeysRef = useRef(new Set<string>());
  const imageStatusChecksRef = useRef(new Map<string, symbol>());
  const imageInspectionVersionsRef = useRef(new Map<string, symbol>());
  const imageSubmissionsRef = useRef(new Set<string>());
  const imageSubmissionOperationsRef = useRef(new Map<string, symbol>());
  const boardExportLocksRef = useRef(new Set<string>());
  const boardExportHeldUrlsRef = useRef(new Set<string>());
  const boardExportCacheRef = useRef(new Map<string, { assetId: string; storageKey: string }>());
  const [exportingBoardIds, setExportingBoardIds] = useState<Set<string>>(new Set());
  const imageAutoResumeAttemptsRef = useRef(new Map<string, number>());
  const imageAutoResumeTimersRef = useRef(new Map<string, number>());
  const videoSubmissionsRef = useRef(new Set<string>());
  const videoSubmissionOperationsRef = useRef(new Map<string, symbol>());
  const [preparingVideoIds, setPreparingVideoIds] = useState<Set<string>>(new Set());
  // Submitted runs stay in history; reopening the editor does not restore a draft.
  const submittedRunIdsRef = useRef(new Set<string>());
  const videoHistoryHydratedRef = useRef(false);
  const uploadInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const videoSectionsRef = useRef<Record<string, HTMLElement | null>>({});
  const scopeMountedRef = useRef(true);
  const ephemeralImageUrlsRef = useRef(new Set<string>());
  const originalBoardBlobsRef = useRef(new Map<string, StoryboardBoardBlob>());
  const historyAccess = useMemo(() => ({
    token, userId,
    inline: async (card: HistoryShot) => {
      const file = await readStoryboardBoardBlob(originalBoardBlobsRef.current, card.imageUrl || "", {
        owner: userId + "\0" + token, runId: run.id, cardId: card.id, recordId: card.imageRecordId || "",
      });
      return new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mime });
    },
  }), [token, userId, run.id]);
  const imageDownloadOwnerRef = useRef(userId + "\0" + token);
  imageDownloadOwnerRef.current = userId + "\0" + token;
  const [videoConfirmationTasks, setVideoConfirmationTasks] = useState(() => new Map<string, boolean>());
  const rememberVideoConfirmation = useCallback((runId: string, cardId: string, taskId: string, data: Parameters<typeof updateVideoConfirmationMap>[2], clientRequestId: string | undefined) => {
    const owner = userId + "\0" + token;
    const card = runRef.current.cards.find(item => item.id === cardId);
    if (!taskId || !card || runRef.current.id !== runId || imageDownloadOwnerRef.current !== owner || card.videoClientRequestId !== clientRequestId
      || card.videoTaskId && card.videoTaskId !== taskId) return;
    const key = storyboardVideoConfirmationKey(userId, runId, card, taskId);
    setVideoConfirmationTasks(current => {
      const latest = runRef.current.cards.find(item => item.id === cardId);
      if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== owner || runRef.current.id !== runId
        || !latest || latest.videoClientRequestId !== clientRequestId || latest.videoTaskId && latest.videoTaskId !== taskId) return current;
      return updateVideoConfirmationMap(current, key, data);
    });
  }, [token, userId]);
  useEffect(() => { setVideoConfirmationTasks(new Map()); }, [userId, token, run.id]);
  const localVideoCacheRef = useRef<VideoLocalAutoCache | null>(null);
  const localVideoCacheScopeRef = useRef("");
  const localVideoIdsUserRef = useRef("");
  // IDs are accepted only from explicit business_task_id/businessTaskId fields.
  // A restored card or a provider task_id alone is not proof of internal ID.
  const localVideoInternalIdsRef = useRef(new Set<string>());
  const localVideoPendingIdsRef = useRef(new Set<string>());
  const queueLocalStoryboardVideo = useCallback((cache: VideoLocalAutoCache, taskId: string, owner: string) => {
    localVideoPendingIdsRef.current.add(taskId);
    void cache.enqueue(taskId).then(result => {
      if (localVideoCacheRef.current !== cache || !scopeMountedRef.current || imageDownloadOwnerRef.current !== owner) return;
      localVideoPendingIdsRef.current.delete(taskId);
      if (result.state === "failed" || result.state === "queue_full" || result.state === "unavailable" || result.state === "invalid" || result.state === "not_ready" || result.state === "expired") {
        setNotice("视频已完成，但本机副本未保存；请下载视频保存。");
      }
    });
  }, []);
  useLayoutEffect(() => {
    // A token refresh retains the same user's authoritative business IDs;
    // switching users must clear them before any new session can enqueue.
    if (localVideoIdsUserRef.current !== userId) {
      localVideoInternalIdsRef.current.clear();
      localVideoPendingIdsRef.current.clear();
      localVideoIdsUserRef.current = userId;
    }
    if (!userId || !token) return;
    let cache: VideoLocalAutoCache;
    try {
      cache = new VideoLocalAutoCache({ userId, token, surface: "storyboard-workbench",
        onRemovalSyncFailure: () => { if (scopeMountedRef.current && imageDownloadOwnerRef.current === userId + "\0" + token) setNotice("视频历史已移除，但本机副本清理未完成，请检查浏览器存储。"); },
      });
    } catch {
      localVideoCacheRef.current = null;
      localVideoCacheScopeRef.current = "";
      return;
    }
    localVideoCacheRef.current = cache;
    localVideoCacheScopeRef.current = userId + "\0" + token;
    // If token rotation cancelled a save already in progress, retry only the
    // previously requested completed IDs, not every running task.
    for (const taskId of localVideoPendingIdsRef.current) {
      queueLocalStoryboardVideo(cache, taskId, localVideoCacheScopeRef.current);
    }
    return () => {
      if (localVideoCacheRef.current === cache) {
        localVideoCacheRef.current = null;
        localVideoCacheScopeRef.current = "";
      }
      cache.dispose();
    };
  }, [userId, token, queueLocalStoryboardVideo]);
  const cacheCompletedStoryboardVideo = useCallback((taskId: string) => {
    const owner = userId + "\0" + token;
    if (!taskId || !localVideoInternalIdsRef.current.has(taskId) || imageDownloadOwnerRef.current !== owner) return;
    const cache = localVideoCacheRef.current;
    if (!cache || localVideoCacheScopeRef.current !== owner) {
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === userId + "\0" + token) setNotice("视频已完成，但浏览器本机缓存不可用；请下载保存。");
      return;
    }
    queueLocalStoryboardVideo(cache, taskId, owner);
  }, [userId, token, queueLocalStoryboardVideo]);
  const saveStoryboardProject = useCallback(async (document: WorkbenchRun, manual = false, forReferenceAdoption = false) => {
    if (!contextReadyRef.current) return false;
    const workspaceGeneration = workspaceGenerationRef.current;
    const batch = manual ? batchAuthorizationRef.current : null;
    const canSave = () => workspaceGeneration === workspaceGenerationRef.current
      && (!batch || (batchAuthorizationRef.current === batch && runRef.current.id === document.id))
      && !initialReferenceBlockedRef.current.has(userId + "\0" + token + "\0" + document.id)
      && (!initialReferenceAdoptionRef.current || forReferenceAdoption);
    if (!canSave()) return false;
    if (isReferenceSessionId(document.id)) throw new Error("独立参考制作不是分镜项目，未写入项目库。");
    const recoveryOwner = userId + "\0" + token;
    const recoveryGeneration = projectRestoreGenerationRef.current;
    const saved = await cloud.save(document, manual, canSave, Boolean(batch));
    if (saved && scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageDownloadOwnerRef.current === recoveryOwner && runRef.current.id === document.id
      && projectRestoreGenerationRef.current === recoveryGeneration) {
      confirmedRecoveryBaseRef.current = storyboardRecoveryContentFingerprint(document);
      lastProjectSaveAtRef.current.set(document.id, Date.now());
      setConfirmedProjectSnapshot(document.id + ":" + JSON.stringify(document));
    }
    return saved;
  }, [cloud.save, token, userId]);

  const saveCurrentProjectDraft = useCallback(async () => {
    const current = runRef.current;
    const owner = userId + "\0" + token;
    if (!current.title.trim() || !contextReadyRef.current || navigationRef.current) return;
    const stillCurrent = () => scopeMountedRef.current && runRef.current.id === current.id && imageDownloadOwnerRef.current === owner;
    const unconfirmedNotice = "项目保存未确认，当前编辑仍在页面，请重试。";
    try {
      const saved = await saveStoryboardProject(createStoryboardPersistenceSnapshot(current), true);
      if (stillCurrent()) setNotice(previous => saved ? (previous === unconfirmedNotice ? "" : previous) : unconfirmedNotice);
    } catch (error) {
      if (stillCurrent()) setNotice(error instanceof Error ? error.message : "项目保存失败，请重试。");
    }
  }, [saveStoryboardProject, token, userId]);
  const imageDownloadOperationsRef = useRef(new ImageDownloadOperations(() => scopeMountedRef.current ? imageDownloadOwnerRef.current : null));
  useEffect(() => () => imageDownloadOperationsRef.current.cancelAll(), [userId, token]);

  const videoSaveActive = useRef(false);
  const openVideoDownload = useCallback(async (card: WorkbenchCard) => {
    if (videoSaveActive.current) return "正在保存视频…";
    if (!card.videoTaskId || !token) return "视频凭证不可用，请刷新后重试。";
    const owner = userId + "\0" + token;
    const operation = imageDownloadOperationsRef.current.begin(owner);
    const title = runRef.current.title;
    videoSaveActive.current = true;
    let message: string;
    try {
      operation.assertCurrent();
      message = await saveStoryboardVideoAs(shotFile(card.order, title, "video", "mp4"), operation.signal, async () => {
        operation.assertCurrent();
        const file = await readShotFile(card, title, "video", historyAccess, operation.signal);
        operation.assertCurrent();
        return file.blob;
      }, () => setNotice("正在保存视频…"));
    } catch (error) {
      message = saveFailure(error);
    } finally {
      operation.finish();
      videoSaveActive.current = false;
    }
    if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner) setNotice(message);
    return message;
  }, [historyAccess, token, userId]);

  const downloadStoryboardImage = useCallback(async (card: WorkbenchCard) => {
    if (!scopeMountedRef.current || !card.imageUrl) return;
    const filename = shotFile(card.order, runRef.current.title, "image", "png");
    if (card.imageDeliveryMode !== "provider_url") {
      triggerDownload(card.imageUrl, filename);
      return;
    }
    const owner = userId + "\0" + token;
    const operation = imageDownloadOperationsRef.current.begin(owner);
    let blobUrl: string | undefined;
    try {
      operation.assertCurrent();
      const reference = GeneratedImageReferenceSchema.safeParse(card.imageRef || { schema: "generated_image_ref.v1", recordId: card.imageRecordId });
      if (!reference.success || reference.data.recordId !== card.imageRecordId) throw new Error("图片归属凭证无效");
      const blob = await readImageDownloadBlob({ kind: "provider_url", recordId: reference.data.recordId }, token, operation.signal);
      operation.assertCurrent();
      blobUrl = URL.createObjectURL(blob);
      triggerDownload(blobUrl, imageDownloadFilename(filename, blob));
    } catch {
      if (!operation.signal.aborted && scopeMountedRef.current && imageDownloadOwnerRef.current === owner) {
        setNotice("图片当前不可下载；任务与费用收据仍保留，请稍后重试");
      }
    } finally {
      operation.finish();
      if (blobUrl) window.setTimeout(() => URL.revokeObjectURL(blobUrl!), 500);
    }
  }, [userId, token]);

  useEffect(() => {
    let active = true;
    const workspaceGeneration = workspaceGenerationRef.current;
    if (view !== "workbench") { setRecoveryReadReady(true); if (!requestedProjectId) setStorageReady(true); return; }
    // A session digest scopes recovery without storing the credential itself.
    void storyboardRecoveryStorageKey(userId, token).then(key => {
      if (!active) return;
      recoveryKeyRef.current = key;
      if (discardedRecoveryRunIdsRef.current.size) {
        try { clearStoryboardWorkspaceRecovery(sessionStorage, key, [...discardedRecoveryRunIdsRef.current]); }
        catch { setNotice("当前工作区已清空；浏览器暂存未能完全移除，普通入口不会恢复旧内容。"); }
      }
      // A plain entry is intentionally a new blank workspace. Recovery is only
      // a bridge for an explicit project URL; otherwise an old failed task or
      // a previous browser draft must never reappear after refresh. History is
      // still available through the dedicated history surface and an explicit
      // ?projectId=... URL.
      if (!initialProjectIdRef.current || workspaceGeneration !== workspaceGenerationRef.current) {
        // Opening a blank workspace is not consent to discard another
        // project's offline edits. Only an explicit reset clears its drafts.
        setRecoveryReadReady(true);
        setStorageReady(true);
        contextReadyRef.current = true;
        setProjectContext("ready");
        return;
      }
      const savedDrafts = readStoryboardRecoveryConflicts(sessionStorage, key).flatMap(draft => {
        const normalized = normalizeRun(draft.run);
        return normalized?.id === initialProjectIdRef.current ? [{ key: draft.key, run: normalized }] : [];
      });
      setSavedRecoveryDrafts(savedDrafts);
      if (savedDrafts[0]) setRecoveryConflictDraft(savedDrafts[0].run);
      if (savedDrafts[1]) setRecoveryExtraDraft(savedDrafts[1].run);
      const recovered = readStoryboardRecovery(sessionStorage, key);
      const restored = recovered && normalizeRun(recovered.run);
      const requiresCloudRestore = Boolean(restored && (recovered.baseContentFingerprint || hasSubmittedWork(restored)));
      const conflictProjectId = initialProjectIdRef.current || restored?.id;
      if (conflictProjectId) {
        const conflict = readStoryboardRecovery(sessionStorage, `${key}:conflict:${encodeURIComponent(conflictProjectId)}`);
        if (conflict) setRecoveryConflictDraft(normalizeRun(conflict.run));
        const extra = readStoryboardRecovery(sessionStorage, `${key}:new-workspace:conflict:${encodeURIComponent(conflictProjectId)}`);
        if (extra) setRecoveryExtraDraft(normalizeRun(extra.run));
      }
      // A saved snapshot is not an offline edit. The gallery can have updated the same project since.
      if (restored && !recovered.matchesSavedBase && (!initialProjectIdRef.current || restored.id === initialProjectIdRef.current)) {
        initialRecoveryRef.current = { run: restored, baseContentFingerprint: recovered.baseContentFingerprint };
        confirmedRecoveryBaseRef.current = recovered.baseContentFingerprint;
        if (!initialProjectIdRef.current && requiresCloudRestore) {
          // A saved session is only a local edit candidate. Its cloud task and
          // revision must be read together before allowing autosave.
          contextReadyRef.current = false;
          setProjectContext("loading");
          setRecoveryProjectId(restored.id);
        } else if (!initialProjectIdRef.current) {
          runRef.current = restored;
          setRun(restored);
          if (hasSubmittedWork(restored)) submittedRunIdsRef.current.add(restored.id);
          contextReadyRef.current = true;
          setProjectContext("ready");
        }
      }
      setRecoveryReadReady(true);
      if (!initialProjectIdRef.current) {
        setStorageReady(true);
        if (!requiresCloudRestore) { contextReadyRef.current = true; setProjectContext("ready"); }
      }
    }).catch(() => { if (active) { setRecoveryReadReady(true); if (!initialProjectIdRef.current) { setStorageReady(true); contextReadyRef.current = true; setProjectContext("ready"); } setNotice("浏览器恢复存储暂不可用，请在离开前保存项目。"); } });
    return () => { active = false; };
  }, [userId, token, view]);

  useEffect(() => {
    if (view === "visual-assets" || requestedProjectId || freshWorkspace) return;
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get("entry") === "agent" && searchParams.get("handoff") === "storyboard" && !agentHandoffConsumedRef.current) {
      agentHandoffConsumedRef.current = true;
      const parsedAgentHandoff = readAgentWorkbenchHandoffAcrossTabs("storyboard-workbench", userId, Date.now(), searchParams.get("handoffId") ?? undefined);
      if (parsedAgentHandoff.ok) {
        const plan = parseStoryboardCanvasImport(parsedAgentHandoff.handoff.payload, { allowQualityWarnings: Boolean(parsedAgentHandoff.handoff.payload.review_warnings?.length) });
        if (plan) {
          setAgentHandoff({ status: "ready", handoff: parsedAgentHandoff.handoff, plan });
          setNotice("已读取创作 Agent 分镜交接预览；确认前不会覆盖工作台，也不会调用模型或扣费");
        } else {
          setAgentHandoff({ status: "error", error: "Agent 分镜机器包未通过工作台校验，未执行导入。" });
        }
      } else {
        setAgentHandoff({ status: "error", error: parsedAgentHandoff.error });
        setNotice(parsedAgentHandoff.error);
      }
    }
    if (
      searchParams.get("entry") === "short-drama"
      && searchParams.get("handoff") === "general-script"
    ) {
      const handoffStorageKey = workbenchUserStorageKey(GENERAL_SCRIPT_HANDOFF_STORAGE_KEY, userId);
      const receiptStorageKey = workbenchUserStorageKey(GENERAL_SCRIPT_HANDOFF_RECEIPT_STORAGE_KEY, userId);
      let handoffRaw: string | null = null;
      let receiptRaw: string | null = null;
      try {
        handoffRaw = sessionStorage.getItem(handoffStorageKey);
        receiptRaw = sessionStorage.getItem(receiptStorageKey);
        // Same-tab handoffs are single use. Remove before parsing so malformed
        // or abandoned content cannot reappear on refresh.
        sessionStorage.removeItem(handoffStorageKey);
        sessionStorage.removeItem(receiptStorageKey);
        for (const legacyKey of [GENERAL_SCRIPT_HANDOFF_STORAGE_KEY, GENERAL_SCRIPT_HANDOFF_RECEIPT_STORAGE_KEY]) {
          localStorage.removeItem(legacyKey);
          sessionStorage.removeItem(legacyKey);
          localStorage.removeItem(workbenchUserStorageKey(legacyKey, userId));
        }
      } catch {}
      const parsedHandoff = parseGeneralScriptStoryboardHandoff(
        handoffRaw,
        {
          nowMs: Date.now(),
          consumedReceiptRaw: receiptRaw,
        },
      );
      if (parsedHandoff.ok) {
        setGeneralScriptHandoff({ status: "ready", handoff: parsedHandoff.value });
        setNotice("已读取通用短剧交接预览；确认前不会覆盖工作台，也不会调用模型或扣费");
      } else {
        setGeneralScriptHandoff({ status: "error", code: parsedHandoff.code, error: parsedHandoff.error });
        setNotice(parsedHandoff.error);
      }
    }

    const reviewId = searchParams.get("review")?.trim();
    if (!reviewId || !/^[a-zA-Z0-9_-]+$/.test(reviewId)) return;
    setNotice(`分享记录 ${reviewId} 已失效或不可访问`);
  }, [freshWorkspace, requestedProjectId, userId, view]);

  useEffect(() => {
    if (view !== "workbench" || !storageReady || !contextReadyRef.current || !recoveryKeyRef.current || recoveryOverwriteBlockedRef.current) return;
    if (run.id !== runRef.current.id) return;
    if (!confirmedProjectSnapshot.startsWith(run.id + ":") && !submittedRunIdsRef.current.has(run.id) && !hasSubmittedWork(run)) {
      if (requestedProjectId || projectToRestore || historyPage || discardedRecoveryRunIdsRef.current.has(run.id)) return;
      try {
        if (hasStoryboardProjectContent(run)) {
          stashUnsubmittedRun(sessionStorage, recoveryKeyRef.current, run);
          setLocalRunStatus("stored");
        } else {
          removeUnsubmittedRun(sessionStorage, recoveryKeyRef.current, run.id);
          setLocalRunChoices(listUnsubmittedRuns(sessionStorage, recoveryKeyRef.current));
          setLocalRunStatus("empty");
        }
      } catch { setLocalRunStatus("error"); }
      return;
    }
    try {
      const key = recoveryKeyRef.current;
      const target = key + "\0" + run.id;
      if (lastRecoveryWriteRef.current !== target) {
        const previous = readStoryboardRecovery(sessionStorage, key);
        if (!previous && sessionStorage.getItem(key) !== null) {
          setNotice("浏览器中的旧稿无法读取，已保留原记录。离开前请先保存当前项目。");
          return;
        }
        if (previous && previous.run.id !== run.id && !previous.matchesSavedBase && previous.baseContentFingerprint !== storyboardRecoveryContentFingerprint(previous.run)) {
          try { preserveStoryboardRecoveryConflict(sessionStorage, key, previous); }
          catch { preserveStoryboardRecoveryConflict(sessionStorage, `${key}:new-workspace`, previous, key); }
        }
      }
      const snapshot = createStoryboardPersistenceSnapshot(run);
      const confirmed = confirmedProjectSnapshot === run.id + ":" + JSON.stringify(snapshot);
      writeStoryboardRecovery(sessionStorage, recoveryKeyRef.current, snapshot,
        confirmed ? storyboardRecoveryContentFingerprint(snapshot) : confirmedRecoveryBaseRef.current);
      removeUnsubmittedRun(sessionStorage, recoveryKeyRef.current, run.id);
      setLocalRunStatus("empty");
      lastRecoveryWriteRef.current = target;
    } catch { setNotice("当前内容仍在页面中，但浏览器恢复存储已满或不可用，请保存项目。"); }
  }, [run, storageReady, view, projectContext, confirmedProjectSnapshot, requestedProjectId, projectToRestore, historyPage]);

  useEffect(() => {
    if (!storageReady) return;
    if (discardedRecoveryRunIdsRef.current.has(run.id)) return;
    runRef.current = run;
    if (submittedRunIdsRef.current.has(run.id)) {
      setHistory((current) => [run, ...current.filter((item) => item.id !== run.id)].slice(0, MAX_HISTORY));
    }
  }, [run, storageReady]);

  useEffect(() => {
    const clearPending = () => { if (projectAutosaveRef.current) window.clearTimeout(projectAutosaveRef.current.timer); projectAutosaveRef.current = null; };
    if (view !== "workbench" || !contextReadyRef.current || navigating || !storageReady || !cloudReady || visualAssetSaving || exportingBoardIds.size > 0
      || initialReferenceBlockedRef.current.has(userId + "\0" + token + "\0" + run.id)) { clearPending(); return; }
    // Only an explicit title edit opts a fresh draft into account history.
    const named = namedProjectId === run.id && Boolean(run.title.trim()) && run.title.trim() !== DEFAULT_STORYBOARD_PROJECT_TITLE;
    const shouldPersist = named || confirmedProjectSnapshot.startsWith(run.id + ":") || submittedRunIdsRef.current.has(run.id) || hasSubmittedWork(run);
    if (!shouldPersist || storyboardProjectSnapshotMatches(run, confirmedProjectSnapshot)) { clearPending(); return; }
    let monitorOnly = false;
    try {
      const prefix = run.id + ":";
      monitorOnly = confirmedProjectSnapshot.startsWith(prefix) && storyboardProjectAutosaveFingerprint(createStoryboardPersistenceSnapshot(run))
        === storyboardProjectAutosaveFingerprint(JSON.parse(confirmedProjectSnapshot.slice(prefix.length)));
    } catch { /* The normal save path presents validation errors. */ }
    const now = Date.now();
    const lastSaved = lastProjectSaveAtRef.current.get(run.id);
    const interval = monitorOnly ? STORYBOARD_MONITOR_CHECKPOINT_MS : STORYBOARD_AUTOSAVE_MIN_INTERVAL_MS;
    const hardEarliest = Math.max(lastSaved === undefined ? 0 : lastSaved + interval, cloud.saveRetryAt || 0);
    const dueAt = Math.max(now + 1200, named && !lastSaved ? 0 : (lastSaved ?? now) + interval, hardEarliest);
    const owner = userId + "\0" + token;
    const pending = projectAutosaveRef.current;
    // Coalesce all cards into one project snapshot. Monitoring updates never
    // restart or multiply the pending timer; business changes may bring it forward.
    if (pending && pending.runId === run.id && pending.owner === owner && pending.dueAt <= dueAt && pending.dueAt >= hardEarliest) return;
    clearPending();
    const runId = run.id;
    const timer = window.setTimeout(() => {
      projectAutosaveRef.current = null;
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || imageDownloadOwnerRef.current !== owner
        || runRef.current.id !== runId || boardExportLocksRef.current.size || visualAssetMutationRef.current
        || initialReferenceBlockedRef.current.has(owner + "\0" + runId)) return;
      try { void saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current)); }
      catch { setVisualAssetError("项目草稿超过保存限制，请缩短超长字段；原文仍保留在当前页面。"); }
    }, Math.max(0, dueAt - now));
    projectAutosaveRef.current = { timer, runId, owner, dueAt };
  }, [namedProjectId, cloudReady, cloud.saveRetryAt, confirmedProjectSnapshot, navigating, run, saveStoryboardProject, storageReady, exportingBoardIds, visualAssetSaving, view, userId, token]);

  useEffect(() => () => { if (projectAutosaveRef.current) window.clearTimeout(projectAutosaveRef.current.timer); projectAutosaveRef.current = null; }, []);
  useEffect(() => {
    if (view !== "workbench") return;
    try { localStorage.removeItem(`storyboard:page-draft:v1:${userId}`); } catch { /* Legacy content is never loaded. */ }
    videoHandoffSource = undefined;
  }, [view, userId, token]);

  const { imageModelId, videoModelId, ratio, imageRatio, imageResolution, videoResolution, videoDuration } = run;
  useEffect(() => {
    if (view !== "workbench" || requestedEntryProjectId || historyPage || !storageReady) return;
    writeStoryboardPreferences(userId, { imageModelId, videoModelId, ratio, imageRatio, imageResolution, videoResolution, videoDuration });
  }, [view, requestedEntryProjectId, historyPage, storageReady, userId, imageModelId, videoModelId, ratio, imageRatio, imageResolution, videoResolution, videoDuration]);

  useEffect(() => {
    if (!storageReady) return;
    historyRef.current = history;
  }, [history, storageReady]);

  const loadVideoHistory = useCallback(async (offset = 0) => {
    if (!storageReady || !token) return;
    videoHistoryAbortRef.current?.abort();
    const controller = new AbortController();
    videoHistoryAbortRef.current = controller;
    const sequence = ++videoHistorySequenceRef.current;
    const identity = videoHistoryIdentityRef.current;
    setVideoHistoryLoading(true);
    setVideoHistoryError("");
    try {
      const tasks: HistoryVideoTask[] = [];
      let cursor: number | null = offset;
      do {
        const response = await fetch(`/api/video/history?surface=storyboard-workbench&limit=100&offset=${cursor}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json().catch(() => ({})) as { tasks?: HistoryVideoTask[]; error?: string; nextOffset?: number | null };
        if (controller.signal.aborted || sequence !== videoHistorySequenceRef.current || identity !== videoHistoryIdentityRef.current) return;
        if (!response.ok) throw new Error(data.error || "视频记录暂时无法读取");
        const page = Array.isArray(data.tasks) ? data.tasks : [];
        tasks.push(...page.filter(item => !tasks.some(existing => existing.id === item.id)));
        cursor = typeof data.nextOffset === "number" && data.nextOffset > cursor ? data.nextOffset : null;
      } while (offset === 0 && cursor !== null && tasks.length < videoHistoryWindowRef.current);
      setVideoHistoryTasks(current => offset ? [...current.filter(item => !tasks.some(task => task.id === item.id)), ...tasks] : tasks);
      videoHistoryWindowRef.current = Math.max(100, offset + tasks.length);
      setVideoHistoryNextOffset(cursor);
      for (const card of runRef.current.cards) {
        const task = matchStoryboardVideoTask(runRef.current, card, tasks);
        if (task) {
          rememberVideoConfirmation(runRef.current.id, card.id, card.videoTaskId || task.id || task.taskIdExternal || "", task, card.videoClientRequestId);
        }
      }
      setHistory((current) => current.map((record) => hydrateRunVideoTasks(record, tasks)));
      setRun((current) => {
        const next = hydrateRunVideoTasks(current, tasks);
        runRef.current = next;
        return next;
      });
    } catch (error) {
      if (!controller.signal.aborted && sequence === videoHistorySequenceRef.current && identity === videoHistoryIdentityRef.current) setVideoHistoryError(error instanceof Error ? error.message : "视频记录暂时无法读取");
    } finally {
      if (sequence === videoHistorySequenceRef.current && identity === videoHistoryIdentityRef.current) setVideoHistoryLoading(false);
    }
  }, [rememberVideoConfirmation, storageReady, token]);

  useEffect(() => {
    setVideoHistoryTasks([]);
    setVideoHistoryNextOffset(null);
    videoHistoryWindowRef.current = 100;
    videoHistoryHydratedRef.current = false;
    return () => { videoHistoryAbortRef.current?.abort(); videoHistorySequenceRef.current++; };
  }, [userId, token]);

  // 旧历史可能只保存了已过期的 videoUrl。用服务端任务记录补回稳定 task id
  // 和最新播放凭据；同时保留独立任务列表，避免后端完成但工程卡片尚未映射时结果消失。
  useEffect(() => {
    if (view !== "workbench" || historyPage || !contextReadyRef.current || !storageReady || !token || videoHistoryHydratedRef.current) return;
    videoHistoryHydratedRef.current = true;
    void loadVideoHistory();
  }, [loadVideoHistory, run.id, storageReady, token, view, historyPage]);

  useEffect(() => {
    if (!historyPage || !storageReady) return;
    void loadVideoHistory();
    void cloud.refresh();
  }, [historyPage, storageReady, loadVideoHistory, cloud.refresh]);

  useEffect(() => {
    if (!run.cards.some((card) => isActiveVideoStatus(card.videoStatus) || imageAttemptNeedsResolution(card))) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [run.cards]);

  useEffect(() => {
    scopeMountedRef.current = true;
    const polls = videoPollControllersRef.current;
    const lifecycles = h3LifecyclePollControllersRef.current;
    const submissions = videoSubmissionControllersRef.current;
    return () => {
      scopeMountedRef.current = false;
      imageDownloadOperationsRef.current.cancelAll();
      for (const url of ephemeralImageUrlsRef.current) URL.revokeObjectURL(url);
      ephemeralImageUrlsRef.current.clear();
      originalBoardBlobsRef.current.clear();
      for (const controller of polls.values()) controller.abort();
      for (const controller of lifecycles.values()) controller.abort();
      for (const controller of submissions.values()) controller.abort();
    };
  }, []);

  useEffect(() => {
    const visible = new Set(run.cards.map(card => card.imageUrl).filter(Boolean));
    if (previewMedia?.url) visible.add(previewMedia.url);
    for (const url of boardExportHeldUrlsRef.current) visible.add(url);
    for (const url of ephemeralImageUrlsRef.current) if (!visible.has(url)) {
      URL.revokeObjectURL(url);
      ephemeralImageUrlsRef.current.delete(url);
      originalBoardBlobsRef.current.delete(url);
    }
  }, [run.cards, previewMedia, exportingBoardIds]);

  useEffect(() => {
    setImageModelCatalogState("loading");
    setVideoModelCatalogState("loading");
    const options = { token, timeoutMs: MODEL_CATALOG_REQUEST_TIMEOUT_MS, retryDelays: MODEL_CATALOG_RETRY_DELAYS_MS };
    const reconcile = (initial: boolean) => {
      setRun(current => {
        // A background publication may change offers, never silently edit an
        // existing shot's duration, ratio or chosen model.
        if (!initial && (current.imageModelId || current.videoModelId || current.videoContract)) return current;
        const next = withStoryboardModelSelection(current, imageModelsRef.current, videoModelsRef.current, !requestedEntryProjectId);
        runRef.current = next;
        return next;
      });
    };
    const stopImages = observeModelDirectory({
      ...options, topic: "image", url: "/api/cover-models?surface=storyboard-workbench",
      apply(data, initial) {
        const models = data.models as ModelApiRecord[];
        const images = selectStoryboardImageModels(models.map(normalizeImageModel).filter(model => Boolean(model.id)));
        if (models.length && !images.length) throw new Error("Invalid image directory");
        imageModelsRef.current = images;
        setImageModels(images);
        setImageModelCatalogState("ready");
        reconcile(initial);
      },
      fail(status, initial) {
        if (initial || status === 401 || status === 403) {
          imageModelsRef.current = [];
          setImageModels([]);
        }
        setImageModelCatalogState("error");
      },
    });
    const stopVideos = observeModelDirectory({
      ...options, topic: "video", url: "/api/video/models?surface=storyboard-workbench",
      apply(data, initial) {
        const offers = (data.models as ModelApiRecord[]).map(normalizeVideoModel).filter(model => Boolean(model.id));
        if (data.models.length && !offers.length) throw new Error("Invalid video directory");
        const nextVideos = data.workspaceOrdered === true ? offers : orderVideoOffers(offers);
        videoModelsRef.current = nextVideos;
        setVideoModels(nextVideos);
        setVideoModelCatalogState("ready");
        reconcile(initial);
      },
      fail(status, initial) {
        if (initial || status === 401 || status === 403) {
          videoModelsRef.current = [];
          setVideoModels([]);
        }
        setVideoModelCatalogState("error");
      },
    });
    return () => { stopImages(); stopVideos(); };
  }, [modelCatalogReloadKey, requestedEntryProjectId, token]);

  const activeImageModel = useMemo(() => imageModels.find((model) => model.id === run.imageModelId), [imageModels, run.imageModelId]);
  const activeVideoModel = useMemo(() => videoModels.find((model) => model.id === run.videoModelId), [run.videoModelId, videoModels]);
  const videoPromptRequired = activeVideoModel?.supportsPrompt !== false;
  const imageCapabilities = useMemo(() => getImageModelCapabilities(activeImageModel), [activeImageModel]);
  // Every resolution any catalog model supports stays visible; the ones the
  // active model cannot produce are rendered disabled instead of disappearing,
  // so switching models never silently locks the user into one size.
  const imageResolutionChoices = useMemo(() => {
    const supported = new Set<string>(imageCapabilities.resolutionOptions);
    for (const model of imageModels) {
      for (const value of getImageModelCapabilities(model).resolutionOptions) supported.add(value);
    }
    const ordered = IMAGE_RESOLUTION_ORDER.filter((value) => supported.has(value));
    return ordered.length ? ordered : imageCapabilities.resolutionOptions;
  }, [imageModels, imageCapabilities.resolutionOptions]);
  const activeImageResolution = effectiveImageResolution(activeImageModel, run.imageResolution);
  const activeVideoResolution = effectiveVideoResolution(activeVideoModel, run.videoResolution);
  const activeVideoDuration = effectiveVideoDuration(activeVideoModel, run.videoDuration);
  const activeVideoPrice = effectiveVideoCharge(activeVideoModel, activeVideoResolution, activeVideoDuration);
  const activeVideoDurationOptions = useMemo(() => videoDurationOptions(activeVideoModel), [activeVideoModel]);
  const activeImageRatio = effectiveImageRatio(run);
  const nativePixels = (tier: string) => activeImageModel?.pixelLabels?.find(label => label.startsWith(tier + " " + activeImageRatio + " "))?.split(" ")[2];
  const activeImageRatioOptions = useMemo(() => supportedImageRatios(activeImageModel), [activeImageModel]);
  const activeVideoRatioOptions = useMemo(() => supportedVideoRatios(activeVideoModel), [activeVideoModel]);
  const activeImageSelectionIssue = activeImageModel
    ? storyboardImageModelSelectionIssue(activeImageModel)
    : "图片模型尚未加载";
  const activeImageRatioIssue = activeImageModel && !activeImageRatioOptions.includes(activeImageRatio) ? "当前图片模型不支持所选图片比例，请重新选择图片比例。" : "";
  const readReferenceImageSettings = useCallback((document: WorkbenchRun) => {
    // Resolve synchronously from the same snapshot used for the shot quote.
    // Only the standalone library owns independent settings.
    if (view === "workbench") {
      const selected = imageModels.find(item => item.id === document.imageModelId);
      return {
        modelId: document.imageModelId,
        resolution: effectiveImageResolution(selected, document.imageResolution),
        ratio: effectiveImageRatio(document),
      };
    }
    const settings = storyboardReferenceImageSettings(document);
    const model = imageModels.find(item => item.id === settings.modelId);
    if (!model) return settings;
    const capabilities = getImageModelCapabilities(model);
    return resolveStoryboardReferenceImageSettings(settings, { resolutionOptions: capabilities.resolutionOptions,
      defaultResolution: capabilities.defaultResolution, aspectRatios: supportedImageRatios(model) });
  }, [imageModels, view]);
  const referenceSettings = readReferenceImageSettings(run);
  const referenceImageModel = imageModels.find(model => model.id === referenceSettings.modelId);
  const referenceImageResolution = effectiveImageResolution(referenceImageModel, referenceSettings.resolution);
  const referenceImageRatioOptions = supportedImageRatios(referenceImageModel);
  const referenceImageSelectionIssue = referenceImageModel ? storyboardImageModelSelectionIssue(referenceImageModel) : "图片模型尚未加载";
  const referenceImageRatioIssue = referenceImageModel && !referenceImageRatioOptions.includes(referenceSettings.ratio) ? "当前参考图模型不支持所选比例，请重新选择参考图比例。" : "";
  const visualAssetGenerationIssue = (referenceImageSelectionIssue
    ? publicModelSelectionNotice(referenceImageSelectionIssue, "参考图模型")
    : "") || referenceImageRatioIssue || (referenceImageModel?.requiresImage || (referenceImageModel?.minReferenceImages || 0) > 0
    ? "当前模型需要已有参考图，不能直接从文字制作参考图。请选择支持文字生图的模型，或从图库选择、上传已有参考图。"
    : "");
  const activeVideoSelectionIssue = activeVideoModel
    ? storyboardVideoModelSelectionIssue(activeVideoModel, {
        ratio: run.ratio,
        duration: activeVideoDuration,
        resolution: run.videoResolution,
      })
    : "视频模型尚未加载";
  const { ready: pendingVideos, skipped: skippedVideos } = planIndependentVideos(
    run.cards.filter(card => !card.removedFromEditor && hasHistoryContent(card)
      && !isActiveVideoStatus(card.videoStatus) && card.videoStatus !== "done"),
    card => {
      if (!needsStoryboardVideoSubmission(card)) return "原任务或费用尚未确认，请先刷新历史状态。";
      if (activeVideoModel && resolveStoryboardAutomaticVideoInputs(activeVideoModel, card).usesStoryboardImage) {
        if (imageAttemptNeedsResolution(card)) return "请先查原生图任务。";
        if (card.continuousImageInputFingerprint && !storyboardProductionImageInputMatch(run, card).matches) return "分镜图已变更，请重新确认。";
      }
      return storyboardCardVideoInputIssue(activeVideoModel, card, run)
        || (videoPromptRequired ? storyboardVideoPromptViolation(card.videoPrompt) : "");
    },
  );
  const activeChannelPause = channelPauseMessage(channelPauses.get(run.videoModelId));
  const batchVideoBlockedReason = !activeVideoModel && videoModelCatalogState === "loading"
    ? "正在读取可用视频模型…"
    : !activeVideoModel && videoModelCatalogState === "error"
    ? "视频模型目录读取失败，请重新读取。"
    : activeVideoSelectionIssue
    ? publicModelSelectionNotice(activeVideoSelectionIssue, "视频模型")
    : activeChannelPause ? activeChannelPause
    : batchMode ? "当前批量任务正在处理，请等待完成。"
    : !pendingVideos.length && skippedVideos.length ? `分段 ${skippedVideos[0].order} · ${skippedVideos[0].issue}`
    : !pendingVideos.length ? (run.cards.some(card => card.videoStatus === "queued" || card.videoStatus === "running") ? "视频正在生成，请等待当前任务完成。" : "暂无待生成的视频")
    : "";
  const canRemotelyCancelVideoTask = useCallback((card: WorkbenchCard) => {
    return storyboardTaskCanCancel(card, videoModels);
  }, [videoModels]);
  const canRequestVideoTermination = useCallback((card: WorkbenchCard) => {
    return storyboardTaskCanRequestTermination(card);
  }, []);
  const submittedVideoTaskLabel = (card: WorkbenchCard) => {
    const model = videoModels.find(item => item.id === card.videoTaskModelId);
    const name = compactPublicVideoModelName(card.videoTaskModelName || (model ? publicModelName(model) : "已提交的视频模型"));
    return `${name}${card.videoTaskDuration ? ` · ${card.videoTaskDuration}秒` : ""}`;
  };
  // An imported draft may open the gallery before a model is selected. Editing
  // uses the project capacity then. Submission validates the actual model again.
  const referenceLimit = !run.imageModelId ? MAX_REFERENCES
    : imageCapabilities.supportsReferenceInput ? Math.min(MAX_REFERENCES, imageCapabilities.maxReferenceImages) : 0;

  const patchRun = useCallback((patch: Partial<WorkbenchRun>) => {
    if (!contextReadyRef.current || navigationRef.current) return;
    setRun((current) => {
      const next = { ...current,
        ...(patch.ratio !== undefined && patch.imageRatio === undefined ? { imageRatio: effectiveImageRatio(current) } : {}),
        ...patch, updatedAt: Date.now() };
      runRef.current = next;
      return next;
    });
  }, []);

  const patchReferenceImageSettings = useCallback((patch: Partial<StoryboardReferenceImageSettings>) => {
    if (!contextReadyRef.current || navigationRef.current || visualAssetGenerationRef.current || visualAssetBatchRef.current) return;
    setRun(current => {
      const workspace = current.visualAssetWorkspace || { drafts: [], candidates: [] };
      const next = { ...current, updatedAt: Date.now(), visualAssetWorkspace: normalizeStoryboardVisualAssetWorkspace({
        ...workspace, generationSettings: { ...readReferenceImageSettings(current), ...patch },
      }) };
      runRef.current = next;
      return next;
    });
  }, [readReferenceImageSettings]);

  const selectReferenceImageModel = useCallback((model: ImageModel) => {
    const issue = storyboardImageModelSelectionIssue(model);
    if (issue) { setVisualAssetError(publicModelSelectionNotice(issue, "参考图模型")); return; }
    const current = readReferenceImageSettings(runRef.current);
    const ratios = supportedImageRatios(model);
    // Keep the tier the user already picked whenever the new model can render it;
    // switching models must not silently push them back to the default.
    const nextResolutions: string[] = getImageModelCapabilities(model).resolutionOptions;
    const keptResolution = nextResolutions.includes(current.resolution)
      ? current.resolution
      : preferredStoryboardImageResolution(model);
    patchReferenceImageSettings({ modelId: model.id, resolution: keptResolution,
      ratio: ratios.includes(current.ratio) ? current.ratio : ratios[0] || current.ratio });
    setVisualAssetError("");
  }, [patchReferenceImageSettings, readReferenceImageSettings]);

  useEffect(() => {
    if (view !== "visual-assets") return;
    if (!runRef.current.visualAssetWorkspace || !referenceImageModel || !contextReadyRef.current || navigationRef.current || visualAssetGenerationRef.current
      || visualAssetBatchRef.current || visualAssetMutationRef.current || referenceUploadOperationRef.current) return;
    const stored = storyboardReferenceImageSettings(runRef.current);
    const effective = readReferenceImageSettings(runRef.current);
    if (stored.modelId !== referenceSettings.modelId || JSON.stringify(stored) === JSON.stringify(effective)) return;
    patchReferenceImageSettings(effective);
  }, [view, run.visualAssetWorkspace, referenceImageModel, referenceSettings.modelId, referenceSettings.resolution, referenceSettings.ratio, patchReferenceImageSettings, readReferenceImageSettings]);

  const patchCard = useCallback((cardId: string, patch: Partial<WorkbenchCard>, runPatch?: Pick<WorkbenchRun, "lastSubmittedAt">, guard?: (current: WorkbenchRun) => boolean) => {
    if (!contextReadyRef.current || navigationRef.current) return;
    setRun((current) => {
      if (guard && !guard(current)) return current;
      const next = {
        ...current,
        ...runPatch,
        updatedAt: Date.now(),
        cards: current.cards.map((card) => card.id === cardId ? { ...card, ...patch,
          ...((patch.imagePrompt !== undefined && patch.imagePrompt !== card.imagePrompt || patch.imageExactText !== undefined && patch.imageExactText !== card.imageExactText
            || patch.imageTextLayoutEnabled !== undefined && patch.imageTextLayoutEnabled !== card.imageTextLayoutEnabled)
            && (card.imageUrl || card.imageRecordId) ? { imageReferenceState: "stale" as const } : {}) } : card),
      };
      runRef.current = next;
      return next;
    });
  }, []);

  const [imageCheckEpoch, setImageCheckEpoch] = useState(0);
  const [closingImages, setClosingImages] = useState<Set<string>>(() => new Set());
  const abandonImageAttempt = useCallback(async (card: WorkbenchCard) => {
    const requestId = card.imageClientRequestId?.trim();
    const trace = deriveStoryboardImageTraceId(card);
    if (!token || !requestId || !trace || card.imageRecoveryReady || card.imageStatus === "done") return;
    if (!window.confirm("停止等待这张分镜图？未发出的任务将尝试终止。已发出的任务若无法取消，仍会在后台处理，交付后按原单结算。可在历史中查看结果。")) return;
    const scope = workspaceGenerationRef.current;
    const project = runRef.current.id;
    const stillCurrent = () => scopeMountedRef.current && workspaceGenerationRef.current === scope
      && runRef.current.id === project && runRef.current.cards.some(item => item.id === card.id
        && item.imageClientRequestId === requestId && deriveStoryboardImageTraceId(item) === trace
        && item.imageStatus !== "done" && !item.imageRecoveryReady);
    setClosingImages(prev => new Set(prev).add(requestId));
    patchCard(card.id, { imageWaitStopped: true }, undefined, stillCurrent);
    try {
      const query = new URLSearchParams({ surface: "storyboard-workbench", action: "stop",
        clientIdempotencyKey: requestId, clientTraceId: trace });
      const { response, data } = await fetchStoryboardJson<StoryboardImageAttemptStatus>("/api/image/status?" + query, {
        method: "POST", headers: { Authorization: "Bearer " + token, "X-Storyboard-Action": "stop", [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE },
        cache: "no-store",
      });
      if (!stillCurrent()) return;
      if (!response.ok || data.state !== "rejected" || !data.canResubmit || data.sameKeyCanResubmit !== false) {
        if (data.state === "completed" || data.state === "expired") {
          setNotice(current => clearResolvedShotNotice(current, card.order));
        } else {
          setNotice(`分段 ${card.order} · 停止核对中  ` + (data.message || data.error || "已停止等待，取消结果待确认。请在历史中查看原单，勿重复生成。"));
        }
        setImageCheckEpoch(n => n + 1);
        return;
      }
      imageInspectionVersionsRef.current.delete(card.id);
      imageStatusChecksRef.current.delete(card.id);
      imageSubmissionOperationsRef.current.delete(card.id);
      imageSubmissionsRef.current.delete(card.id);
      clearBrowserClientAttempt("storyboard-image:" + project + ":" + card.id, requestId);
      patchCard(card.id, {
        imageStatus: data.code === "STORYBOARD_IMAGE_STOPPED" ? "cancelled" : "failed",
        imageWaitStopped: true, imageRetryBlocked: false, imageRecoveryReady: false,
        imageClientRequestId: undefined, imageClientTraceId: undefined, imageRequestSnapshot: undefined,
        imageClientRequestFingerprint: undefined, imageBillingState: "not_charged",
        imageError: data.message || "任务已结束，可以重试。",
      }, undefined, stillCurrent);
      setNotice(data.message || "任务已结束，可以重试。");
    } catch {
      if (stillCurrent()) {
        setNotice(`分段 ${card.order} · 停止核对中  原任务仍保留。交付后按原单结算，请勿重复生成。`);
        setImageCheckEpoch(n => n + 1);
      }
    } finally {
      setClosingImages(prev => { const next = new Set(prev); next.delete(requestId); return next; });
    }
  }, [patchCard, token]);

  const saveVisualAssetContext = useCallback(async (document: WorkbenchRun, manual = false): Promise<boolean> => {
    if (!isReferenceSessionId(document.id)) return saveStoryboardProject(createStoryboardPersistenceSnapshot(document), manual);
    try {
      const previous = referenceContextRef.current?.sessionId === document.id ? referenceContextRef.current : restoredReferenceContextsRef.current.get(document);
      if (!previous) throw new Error("参考制作上下文不存在，原结果仍保留。");
      const workspace = document.visualAssetWorkspace || { drafts: [], candidates: [] };
      const settings = storyboardReferenceImageSettings(document);
      const saved = saveReferenceWorkspace(window.localStorage, userId, { ...previous, modelId: settings.modelId,
        resolution: settings.resolution, ratio: settings.ratio, workspace: { ...workspace, drafts: workspace.drafts,
          candidates: workspace.candidates.map(({ projectId: _projectId, ...candidate }) => candidate) } });
      if (referenceContextRef.current?.sessionId === document.id) {
        referenceContextRef.current = saved;
        writeReferenceSessionId(window.sessionStorage, userId, document.id);
      }
      return true;
    } catch (error) { setVisualAssetError(error instanceof Error ? error.message : "本地参考制作保存未确认，本次未提交。"); return false; }
  }, [saveStoryboardProject, userId]);

  const restoreVisualAssetContext = useCallback(async (scope: { kind: "project"; projectId: string } | { kind: "reference-session"; referenceSessionId: string }): Promise<WorkbenchRun | null> => {
    if (scope.kind === "project") return normalizeRun(await cloud.restore(scope.projectId));
    const document = readReferenceWorkspace(window.localStorage, userId, scope.referenceSessionId);
    if (!document) return null;
    const adapter = { ...createRun(1), id: document.sessionId, cards: [], imageModelId: document.modelId,
      imageResolution: document.resolution, imageRatio: document.ratio, visualAssetWorkspace: document.workspace };
    restoredReferenceContextsRef.current.set(adapter, document);
    return adapter;
  }, [cloud.restore, userId]);

  useEffect(() => {
    if (!referenceOnly) return;
    try {
      const id = readReferenceSessionId(window.sessionStorage, userId);
      const stored = id ? readReferenceWorkspace(window.localStorage, userId, id) : null;
      if (id && !stored) throw new Error("原参考制作记录不存在，未新建或覆盖。");
      const document: ReferenceWorkspace = stored || { schema: "storyboard-reference-workspace.v1", sessionId: `reference-session_${crypto.randomUUID()}`,
        revision: 0, modelId: "", resolution: "2K", ratio: "16:9", workspace: { drafts: [], candidates: [] } };
      referenceContextRef.current = document;
      const next = { ...runRef.current, id: document.sessionId, cards: [], imageModelId: document.modelId || runRef.current.imageModelId,
        imageResolution: document.resolution, imageRatio: document.ratio, visualAssetWorkspace: document.workspace };
      runRef.current = next; setRun(next); setStorageReady(true); contextReadyRef.current = true; setProjectContext("ready");
    } catch (error) { contextReadyRef.current = false; setProjectContext("error"); setProjectContextError(error instanceof Error ? error.message : "参考制作记录无法读取，原记录已保留。"); }
    return () => { contextReadyRef.current = false; };
  }, [referenceOnly, userId]);

  const changeVisualAssetDrafts = useCallback((drafts: StoryboardVisualAssetDraft[]) => {
    if (!contextReadyRef.current || navigationRef.current || !scopeMountedRef.current) return;
    const current = runRef.current;
    // Keep the complete editable text in memory; the persistence schema rejects
    // oversize input explicitly before navigation or generation, without slicing it.
    const next = { ...current, updatedAt: Date.now(), visualAssetWorkspace: { ...current.visualAssetWorkspace, drafts: structuredClone(drafts), candidates: current.visualAssetWorkspace?.candidates || [] } };
    if (next.directorIntake?.phase === "planned") next.directorIntake = pruneStoryboardDirectorAssetConfirmations(next);
    runRef.current = next; setRun(next);
    if (isReferenceSessionId(next.id)) void saveVisualAssetContext(next);
  }, [saveVisualAssetContext]);

  const rememberVisualAssetCandidate = useCallback((candidate: DrawerVisualAsset, projectId: string, originalId?: string) => {
    if (!scopeMountedRef.current || !contextReadyRef.current || runRef.current.id !== projectId) throw new Error("项目已切换，资产结果保留在原请求中，请查询原项目。");
    const next = withVisualAssetCandidate(runRef.current, candidate, originalId);
    runRef.current = next; setRun(next);
    setVisualAssetCandidates(items => [candidate, ...items.filter(item => item.assetId !== (originalId || candidate.assetId) && item.assetId !== candidate.assetId)]);
    return next;
  }, []);

  const rememberDirectorAssetExport = useCallback((candidate: DrawerVisualAsset, projectId: string) => {
    if (!scopeMountedRef.current || !contextReadyRef.current || runRef.current.id !== projectId) throw new Error("项目已切换，图库副本已保留，请读取原项目。");
    const next = withDirectorAssetLibrarySave(runRef.current, candidate);
    runRef.current = next; setRun(next);
    setVisualAssetCandidates(items => [candidate, ...items.filter(item => item.assetId !== candidate.assetId || item.planId !== candidate.planId)]);
    return next;
  }, []);

  const galleryReadId = useRef(0);
  const loadVisualAssetCandidates = useCallback(async (offset = 0) => {
    const readId = ++galleryReadId.current;
    const owner = imageDownloadOwnerRef.current;
    const active = () => scopeMountedRef.current && galleryReadId.current === readId && imageDownloadOwnerRef.current === owner;
    if (!token) {
      setVisualAssetCandidates([]);
      setVisualAssetNextOffset(null);
      setVisualAssetLoading(false);
      setVisualAssetError("请先登录后读取自己的视觉资产");
      return;
    }
    setVisualAssetLoading(true);
    setVisualAssetError("");
    try {
      const response = await fetch(`/api/storyboard/visual-assets?offset=${offset}&limit=60`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({})) as {
        assets?: Array<{ assetId?: string; previewUrl?: string; prompt?: string; storageKey?: string; role?: VisualAssetRole; name?: string; projectId?: string; createdAt?: string; tags?: string[]; customCategory?: string; sceneId?: string; sceneZone?: string; cameraCoverage?: DrawerVisualAsset["cameraCoverage"]; fixedAnchors?: string[]; allowedSegmentKinds?: string[]; derivedFromAssetId?: string }>;
        error?: string; nextOffset?: number | null;
      };
      if (!response.ok) throw new Error(data.error || "视觉资产历史暂时无法读取");
      const candidates: OwnedVisualAsset[] = [];
      const seen = new Set<string>();
      for (const item of data.assets || []) {
        const assetId = String(item.assetId || "").trim();
        const previewUrl = String(item.previewUrl || "").trim();
        if (!assetId || !previewUrl || seen.has(assetId)) continue;
        seen.add(assetId);
        candidates.push({
          assetId,
          planId: visualAssetPlanId(assetId, candidates.length),
          previewUrl,
          prompt: String(item.prompt || "").trim(),
          name: String(item.name || "").trim() || `我的视觉资产 ${candidates.length + 1}`,
          role: item.role && ["character", "pet", "environment", "prop"].includes(item.role) ? item.role : "prop",
          storageKey: String(item.storageKey || "").trim() || undefined,
          projectId: String(item.projectId || "").trim() || undefined,
          createdAt: String(item.createdAt || "").trim() || undefined,
          tags: item.tags || [], customCategory: item.customCategory || "", source: "personal",
          sceneId: item.sceneId, sceneZone: item.sceneZone, cameraCoverage: item.cameraCoverage,
          fixedAnchors: item.fixedAnchors, allowedSegmentKinds: item.allowedSegmentKinds, derivedFromAssetId: item.derivedFromAssetId,
          saved: true,
        });
      }
      if (!active()) return;
      setVisualAssetCandidates((current) => [...current.filter(item => (!item.saved || offset > 0) && !candidates.some(next => next.assetId === item.assetId)), ...candidates]);
      setVisualAssetNextOffset(typeof data.nextOffset === "number" ? data.nextOffset : null);
    } catch (error) {
      if (active()) setVisualAssetError(error instanceof Error ? error.message : "视觉资产历史暂时无法读取");
      // Preserve project candidates when the library read fails.
    } finally {
      if (active()) setVisualAssetLoading(false);
    }
  }, [token]);

  const loadPresetAssets = useCallback(async () => {
    if (!token) return;
    setPresetsLoading(true);
    try {
      const response = await fetch("/api/storyboard/presets?limit=100", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const result = await response.json() as { presets?: StoryboardPresetPublic[]; error?: string };
      if (!response.ok || !Array.isArray(result.presets)) throw new Error(result.error || "平台预设暂时无法读取");
      setPresetAssets(result.presets.map(item => ({ ...item, assetId: item.presetId, planId: visualAssetPlanId(item.presetId),
        presetRevision: item.revision, source: "platform-preset", saved: true })));
    } catch (error) { setVisualAssetError(error instanceof Error ? error.message : "平台预设暂时无法读取"); }
    finally { setPresetsLoading(false); }
  }, [token]);
  useEffect(() => { void loadPresetAssets(); void loadVisualAssetCandidates(); }, [loadPresetAssets, loadVisualAssetCandidates]);

  const updateVisualAssetMetadata = useCallback(async (asset: DrawerVisualAsset) => {
    if (!token || !asset.saved || asset.source === "platform-preset") return false;
    const projectId = runRef.current.id;
    try {
      const response = await fetch("/api/storyboard/visual-assets", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ assetId: asset.assetId, role: asset.role, name: asset.name, prompt: asset.prompt || "", projectId: referenceOnly ? "" : asset.projectId || "", tags: asset.tags || [], customCategory: asset.customCategory || "",
          sceneId: asset.sceneId, sceneZone: asset.sceneZone, cameraCoverage: asset.cameraCoverage, fixedAnchors: asset.fixedAnchors || [], allowedSegmentKinds: asset.allowedSegmentKinds || [], derivedFromAssetId: asset.derivedFromAssetId }) });
      const data = await response.json();
      if (!response.ok || !data.asset?.assetId) throw new Error(data.error || "资产信息保存未确认");
      const updated = { ...asset, ...data.asset, saved: true };
      if (runRef.current.visualAssetWorkspace?.candidates.some(item => item.assetId === asset.assetId)) {
        const next = rememberVisualAssetCandidate(updated, projectId);
        if (!await saveVisualAssetContext(createStoryboardPersistenceSnapshot(next), true)) throw new Error("资产库信息已保存；项目记录尚未保存，请保留本页后重试保存项目。");
      } else if (scopeMountedRef.current && runRef.current.id === projectId) setVisualAssetCandidates(items => items.map(item => item.assetId === asset.assetId ? updated : item));
      setNotice("资产信息已保存，刷新后可读回"); return true;
    } catch (error) { setVisualAssetError(error instanceof Error ? error.message : "资产信息保存失败"); return false; }
  }, [rememberVisualAssetCandidate, saveVisualAssetContext, token, referenceOnly]);

  const inspectStoryboardImageAttempt = useCallback(async (card: WorkbenchCard, signal?: AbortSignal) => {
    const clientIdempotencyKey = String(card.imageClientRequestId || "").trim();
    const clientTraceId = deriveStoryboardImageTraceId(card);
    if (!token || !clientIdempotencyKey || !clientTraceId) return null;
    const query = new URLSearchParams({ clientIdempotencyKey, clientTraceId, surface: "storyboard-workbench" });
    const { response, data } = await fetchStoryboardJson<StoryboardImageAttemptStatus>(`/api/image/status?${query.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error(data.error || "生图状态暂时无法确认");
    return data;
  }, [token]);

  const readOwnedStoryboardImage = useCallback(async (
    reference: { assetId?: string; storageKey?: string },
    expectedAspectRatio?: WorkbenchRatio,
  ) => {
    if (!token || (!reference.assetId && !reference.storageKey)) throw new Error("图片资产标识缺失");
    const query = new URLSearchParams();
    if (reference.assetId) query.set("assetId", reference.assetId);
    if (reference.storageKey) query.set("storageKey", reference.storageKey);
    const result = await fetchStoryboardJson(`/api/storyboard/image?${query.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const response = result.response;
    const data = result.data as {
      url?: string;
      assetId?: string;
      storageKey?: string;
      error?: string;
    };
    if (!response.ok || !data.url || !data.assetId || !data.storageKey) {
      throw new Error(data.error || "故事板图片读取失败");
    }
    const dimensions = await browserImageReady(data.url);
    if (expectedAspectRatio && !imageDimensionsMatchAspectRatio(dimensions.width, dimensions.height, expectedAspectRatio)) {
      throw new RetryableImageFileError(`实际图片 ${dimensions.width}×${dimensions.height} 与 ${expectedAspectRatio} 不一致`);
    }
    return { url: data.url, assetId: data.assetId, storageKey: data.storageKey, ...dimensions };
  }, [token]);

  const restoreOwnedBoard = useCallback(async (cardId: string, recordId?: string, inspectionGuard?: (current: WorkbenchRun) => boolean): Promise<boolean> => {
    const currentId = runRef.current.id;
    const owner = userId + "\0" + token;
    const card = runRef.current.cards.find(item => item.id === cardId);
    if (!isOwnedStoryboardBoard(card, recordId)) return false;
    if (boardExportLocksRef.current.has(cardId) || imageDownloadOwnerRef.current !== owner) return true;
    const stillOwned = () => scopeMountedRef.current && (!inspectionGuard || inspectionGuard(runRef.current)) && imageDownloadOwnerRef.current === owner && runRef.current.id === currentId && runRef.current.cards.some(item => item.id === cardId && item.imageRecordId === card!.imageRecordId && item.imageAssetId === card!.imageAssetId && item.imageStorageKey === card!.imageStorageKey && isOwnedStoryboardBoard(item));
    try {
      const owned = await readOwnedStoryboardImage({ assetId: card!.imageAssetId, storageKey: card!.imageStorageKey }, card!.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(runRef.current));
      if (owned.assetId !== card!.imageAssetId || owned.storageKey !== card!.imageStorageKey) throw new Error("故事板归属标识不一致");
      if (card!.imageWidth && card!.imageHeight && (owned.width !== card!.imageWidth || owned.height !== card!.imageHeight)) throw new Error("原故事板完整尺寸已变化，未替换原图。");
      if (stillOwned()) patchCard(cardId, { imageStatus: "done", imageUrl: owned.url, imageWidth: owned.width, imageHeight: owned.height, imageValidatedAt: Date.now(), imageRef: undefined, imageDeliveryMode: undefined, imageRecoveryReady: false, imageRetryBlocked: false, imageError: undefined }, undefined, inspectionGuard);
    } catch (error) { if (stillOwned()) patchCard(cardId, { imageStatus: "done", imageValidatedAt: undefined, imageRecoveryReady: false, imageRetryBlocked: false, imageError: `${error instanceof Error ? error.message : "保存的故事板暂不可读取"}；请重新读取原图，不会重新生成。` }, undefined, inspectionGuard); }
    return true;
  }, [patchCard, readOwnedStoryboardImage, token, userId]);

  const saveBoardForVideo = useCallback(async (cardId: string, ownsVideoPreparation = false): Promise<boolean> => {
    if (!token || !scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || boardExportLocksRef.current.has(cardId) || imageSubmissionsRef.current.has(cardId) || videoSubmissionsRef.current.has(cardId) && !ownsVideoPreparation) return false;
    const beforeRun = runRef.current;
    const before = beforeRun.cards.find(card => card.id === cardId);
    if (!before?.imageRecordId || !needsStoryboardBoardExport(before) || !hasValidatedImage(before) || isActiveVideoStatus(before.videoStatus)) return false;
    const originalUrl = before.imageUrl!;
    const owner = userId + "\0" + token;
    if (originalUrl.startsWith("blob:") && !ephemeralImageUrlsRef.current.has(originalUrl)) { setNotice("原临时分镜图不属于当前页面，未保存。"); return false; }
    const stillCurrent = () => scopeMountedRef.current && imageDownloadOwnerRef.current === owner && contextReadyRef.current && runRef.current.id === beforeRun.id && runRef.current.cards.some(card => card.id === cardId && card.imageRecordId === before.imageRecordId && card.imageUrl === originalUrl && needsStoryboardBoardExport(card));
    boardExportHeldUrlsRef.current.add(originalUrl);
    boardExportLocksRef.current.add(cardId); setExportingBoardIds(new Set(boardExportLocksRef.current));
    let attemptedPatch: Partial<WorkbenchCard> | undefined;
    try {
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(beforeRun), true)) {
        throw new Error("分镜记录尚未保存，原图仍保留，请重试。");
      }
      if (!stillCurrent()) return false;
      const owned = await saveStoryboardBoardOriginal({ userId, runId: beforeRun.id, cardId, recordId: before.imageRecordId || "", url: originalUrl,
        width: before.imageWidth || 0, height: before.imageHeight || 0, token, cache: boardExportCacheRef.current, stillCurrent,
        readOriginal: async url => readStoryboardBoardBlob(originalBoardBlobsRef.current, url, { owner, runId: beforeRun.id, cardId, recordId: before.imageRecordId || "" }),
        readOwned: async reference => readOwnedStoryboardImage(reference, before.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(beforeRun)) });
      if (!stillCurrent()) throw new Error("原故事板已变化，保存副本保留，未更改当前卡片。");
      attemptedPatch = { imageAssetId: owned.assetId, imageStorageKey: owned.storageKey, imageUrl: owned.url, imageWidth: owned.width, imageHeight: owned.height,
        imageRef: undefined, imageDeliveryMode: undefined, imageStatus: "done", imageValidatedAt: Date.now(), imageRecoveryReady: false, imageRetryBlocked: false, imageError: undefined };
      const latest = runRef.current;
      const next = { ...latest, updatedAt: Date.now(), cards: latest.cards.map(card => card.id === cardId ? { ...card, ...attemptedPatch } : card) };
      runRef.current = next; setRun(next);
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(next), true)) throw new Error("原图副本已保存，但项目绑定未确认；原临时图保留，可重试保存绑定。");
      if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== owner || !contextReadyRef.current || navigationRef.current || runRef.current.id !== beforeRun.id
        || !runRef.current.cards.some(card => card.id === cardId && card.imageRecordId === before.imageRecordId && card.imageAssetId === owned.assetId && card.imageStorageKey === owned.storageKey && isOwnedStoryboardBoard(card))) return false;
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === beforeRun.id) setNotice("分镜图已保存并可用于视频；未生成视频或加入角色库。");
      return true;
    } catch (error) {
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === beforeRun.id) {
        if (attemptedPatch) { const current = runRef.current; const next = { ...current, cards: current.cards.map(card => card.id === cardId && card.imageRecordId === before.imageRecordId ? rollbackStoryboardBoardBinding(card, before, attemptedPatch!) : card) }; runRef.current = next; setRun(next); }
        if (imageDownloadOwnerRef.current === owner) setNotice(error instanceof Error ? error.message : "保存未确认，原分镜图仍保留。");
      }
      return false;
    } finally { boardExportHeldUrlsRef.current.delete(originalUrl); boardExportLocksRef.current.delete(cardId); if (scopeMountedRef.current) setExportingBoardIds(new Set(boardExportLocksRef.current)); }
  }, [readOwnedStoryboardImage, saveStoryboardProject, token, userId]);

  const loadImportImages = useCallback(async (offset: number): Promise<{ assets: ImportReferenceImage[]; nextOffset: number | null }> => {
    if (!token || !scopeMountedRef.current) throw new Error("请先登录后读取自己的图片。");
    const owner = imageDownloadOwnerRef.current;
    const response = await fetch(`/api/storyboard/visual-assets?includeUnclassified=1&offset=${offset}&limit=24`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const data = await response.json() as { assets?: Array<ImportReferenceImage & { classified?: boolean }>; nextOffset?: number | null; error?: string };
    if (!response.ok) throw new Error(data.error || "图片库读取失败。");
    const assets = (data.assets || []).filter(image => image.classified === false && Boolean(image.assetId && image.storageKey && image.previewUrl))
      .map((image, index) => ({ ...image, name: image.name && image.name !== "未命名视觉资产" ? image.name : `图片 ${String(offset + index + 1).padStart(3, "0")}` }));
    if (!scopeMountedRef.current || owner !== imageDownloadOwnerRef.current) throw new Error("图库已切换，请重新选择。");
    return { assets, nextOffset: typeof data.nextOffset === "number" ? data.nextOffset : null };
  }, [token]);

  const importReferenceImage = useCallback(async (image: ImportReferenceImage, input: DrawerVisualAssetInput, uploadOperationId?: string): Promise<DrawerVisualAsset | null> => {
    if (!contextReadyRef.current || navigationRef.current || (visualAssetMutationRef.current && (!uploadOperationId || referenceUploadOperationRef.current !== uploadOperationId)) || visualAssetGenerationRef.current || !scopeMountedRef.current) return null;
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    const contextId = runRef.current.id;
    const importOwner = userId + "\0" + token;
    const importCurrent = () => scopeMountedRef.current && contextReadyRef.current && runRef.current.id === contextId && imageDownloadOwnerRef.current === importOwner;
    let attemptedEntry: NonNullable<WorkbenchRun["visualAssetWorkspace"]>["candidates"][number] | undefined;
    let originalEntry: typeof attemptedEntry;
    const rollback = () => {
      if (!scopeMountedRef.current || runRef.current.id !== contextId || !attemptedEntry) return;
      const current = runRef.current;
      if (!current.visualAssetWorkspace?.candidates.includes(attemptedEntry)) return;
      const entries = current.visualAssetWorkspace.candidates.flatMap(entry => entry === attemptedEntry ? originalEntry ? [originalEntry] : [] : [entry]);
      const next = { ...current, visualAssetWorkspace: { ...current.visualAssetWorkspace, candidates: entries } };
      runRef.current = next; setRun(next);
    };
    try {
      const owned = await readOwnedStoryboardImage({ assetId: image.assetId, storageKey: image.storageKey });
      if (owned.assetId !== image.assetId || owned.storageKey !== image.storageKey) throw new Error("图片归属标识不一致，未导入。");
      if (!importCurrent()) return null;
      const current = runRef.current;
      if (requestedSlotId && !current.visualAssetWorkspace?.drafts.some(draft => draft.planId === requestedSlotId) && !current.visualAssetPlan?.assets.some(asset => asset.id === requestedSlotId)) throw new Error("原参考位置不存在，请返回工作台重新选择。");
      const candidate: DrawerVisualAsset = { ...input, assetId: owned.assetId, storageKey: owned.storageKey, previewUrl: owned.url,
        saved: false, source: "personal", projectId: referenceOnly ? undefined : contextId };
      originalEntry = current.visualAssetWorkspace?.candidates.find(entry => entry.assetId === candidate.assetId);
      const next = withVisualAssetCandidate(current, candidate);
      attemptedEntry = next.visualAssetWorkspace?.candidates.find(entry => entry.assetId === candidate.assetId);
      runRef.current = next; setRun(next);
      if (!await saveVisualAssetContext(next, true)) { rollback(); return null; }
      if (!importCurrent()) { rollback(); return null; }
      setVisualAssetCandidates(items => [candidate, ...items.filter(item => item.assetId !== candidate.assetId)]);
      return candidate;
    } catch (error) { rollback(); if (scopeMountedRef.current && runRef.current.id === contextId) setVisualAssetError(error instanceof Error ? error.message : "图片导入未确认，原选择已保留。"); return null; }
    finally { if (!uploadOperationId && scopeMountedRef.current && runRef.current.id === contextId) { visualAssetMutationRef.current = false; setVisualAssetSaving(false); } }
  }, [readOwnedStoryboardImage, referenceOnly, requestedSlotId, saveVisualAssetContext, userId, token]);

  useEffect(() => {
    if (!contextReadyRef.current || !userId || projectContext !== "ready") return;
    try {
      const pending = readReferenceUploadPending(localStorage, userId);
      referenceUploadPendingRef.current = pending; setReferenceUploadPending(pending);
      const current = runRef.current;
      const missing = pending.filter(item => item.contextId === current.id && !current.visualAssetWorkspace?.drafts.some(draft => draft.planId === item.draft.planId));
      if (missing.length) {
        const workspace = normalizeStoryboardVisualAssetWorkspace({ ...current.visualAssetWorkspace, drafts: [...(current.visualAssetWorkspace?.drafts || []), ...missing.map(item => item.draft)], candidates: current.visualAssetWorkspace?.candidates || [] })!;
        const next = { ...current, visualAssetWorkspace: workspace }; runRef.current = next; setRun(next);
      }
    } catch (error) { setVisualAssetError(error instanceof Error ? error.message : "上传记录读取失败，原记录已保留。"); }
  }, [projectContext, run.id, userId]);

  const postReferenceFile = useCallback(async (originalFile: File) => {
    const form = new FormData();
    form.set("file", originalFile); form.set("category", "image"); form.set("source", "storyboard-reference-upload");
    const response = await fetch("/api/storage/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form, redirect: "error", signal: AbortSignal.timeout(60000) });
    const data = await response.json() as { success?: boolean; file?: { key?: string }; error?: string };
    if (!response.ok || data.success !== true || !data.file?.key) throw new Error(data.error || "上传结果未确认，请在我的图片中核对原图，勿重复上传。");
    return { storageKey: data.file.key };
  }, [token]);

  const savePrivateReferenceFile = useCallback(async (file: File, role: DrawerVisualAsset["role"]) => {
    if (!token || !contextReadyRef.current || visualAssetMutationRef.current || navigationRef.current) throw new Error("当前操作尚未结束。");
    const owner = imageDownloadOwnerRef.current;
    const project = runRef.current.id;
    const active = () => scopeMountedRef.current && owner === imageDownloadOwnerRef.current && project === runRef.current.id;
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    try {
      await describeReferenceUpload(file);
      if (!active()) return;
      const ref = await postReferenceFile(file);
      if (!active()) return;
      const image = await readOwnedStoryboardImage(ref);
      if (!active()) return;
      const name = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 80) || "参考图";
      const response = await fetch("/api/storyboard/visual-assets", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ assetId: image.assetId, role, name, projectId: "", prompt: "", tags: [] }), signal: AbortSignal.timeout(30000) });
      const saved = await response.json();
      if (!response.ok || saved.asset?.assetId !== image.assetId || !saved.asset.previewUrl) throw new Error("原图已上传，请在我的图片中核对后重新导入。");
      if (active()) setVisualAssetCandidates(items => [{ ...saved.asset, planId: visualAssetPlanId(image.assetId), source: "personal", saved: true }, ...items.filter(item => item.assetId !== image.assetId)]);
    } finally {
      visualAssetMutationRef.current = false;
      if (active()) setVisualAssetSaving(false);
    }
  }, [postReferenceFile, readOwnedStoryboardImage, token]);

  const uploadReferenceImage = useCallback(async (file: File | undefined, input: DrawerVisualAssetInput): Promise<DrawerVisualAsset | null> => {
    if (!contextReadyRef.current || navigationRef.current || referenceUploadOperationRef.current || visualAssetMutationRef.current || visualAssetGenerationRef.current || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size || boardExportLocksRef.current.size) return null;
    const owner = userId + "\0" + token, contextId = runRef.current.id;
    const operationId = crypto.randomUUID(); referenceUploadOperationRef.current = operationId;
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    const stillCurrent = () => scopeMountedRef.current && contextReadyRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === contextId && referenceUploadOperationRef.current === operationId && Boolean(runRef.current.visualAssetWorkspace?.drafts.some(draft => draft.planId === input.planId));
    const persist = (pending: ReferenceUploadPending | null, removeId?: string) => {
      const remember = () => { if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner) { const next = [...referenceUploadPendingRef.current.filter(item => item.id !== (pending?.id || removeId)), ...(pending ? [pending] : [])]; referenceUploadPendingRef.current = next; setReferenceUploadPending(next); } };
      // Retain a confirmed key in RAM even if storage becomes unavailable after upload.
      if (pending?.storageKey) remember();
      writeReferenceUploadPending(localStorage, userId, pending, removeId);
      if (!pending?.storageKey) remember();
    };
    try {
      const original = referenceUploadPendingRef.current.find(item => item.contextId === contextId && item.draft.planId === input.planId) || readReferenceUploadPending(localStorage, userId).find(item => item.contextId === contextId && item.draft.planId === input.planId);
      if (file && original) throw new Error("此位置已有待确认上传，请先读取原上传图，勿重复上传。");
      let pending = original;
      if (!pending) {
        if (!file) throw new Error("没有可恢复的原上传记录。");
        const description = await describeReferenceUpload(file);
        const draft = runRef.current.visualAssetWorkspace?.drafts.find(item => item.planId === input.planId);
        if (!draft || !stillCurrent()) throw new Error("参考位置已变化，未上传。");
        pending = { id: crypto.randomUUID(), contextId, contextKind: referenceOnly ? "reference-session" : "project", draft: { ...draft, ...input, tagsText: (input.tags || []).join("，"), customCategory: input.customCategory || "" }, ...description, status: "uploading" };
        // An independent reference session remains local; make its identity recoverable before upload.
        if (referenceOnly && !await saveVisualAssetContext(runRef.current, true)) throw new Error("参考草稿未保存，未上传图片。");
      }
      const result = await resolveReferenceUpload({ pending, file, persist, stillCurrent,
        upload: postReferenceFile,
        readOwned: storageKey => readOwnedStoryboardImage({ storageKey }),
        register: (owned, receipt) => importReferenceImage({ assetId: owned.assetId, storageKey: owned.storageKey, previewUrl: owned.url, name: receipt.draft.name }, { role: receipt.draft.role, name: receipt.draft.name, prompt: receipt.draft.prompt, planId: receipt.draft.planId, tags: receipt.draft.tagsText.split(/[，,]/u).map(tag => tag.trim()).filter(Boolean), customCategory: receipt.draft.customCategory || undefined }, operationId),
      });
      if (stillCurrent()) setNotice("");
      return result;
    } catch (error) { if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === contextId) setVisualAssetError(error instanceof Error ? error.message : "上传未确认，原记录已保留。"); return null; }
    finally { if (referenceUploadOperationRef.current === operationId) { referenceUploadOperationRef.current = null; visualAssetMutationRef.current = false; if (scopeMountedRef.current) setVisualAssetSaving(false); } }
  }, [importReferenceImage, postReferenceFile, readOwnedStoryboardImage, referenceOnly, saveVisualAssetContext, token, userId]);

  useEffect(() => {
    if (!contextReadyRef.current || !token || visualAssetLoading) return;
    const workspace = run.visualAssetWorkspace;
    if (visualAssetMutationRef.current) return;
    if (!workspace?.candidates.length) return;
    let active = true;
    const projectId = run.id;
    void Promise.all(workspace.candidates.map(async metadata => {
      try {
        if (metadata.projectId && metadata.projectId !== projectId) throw new Error("项目不匹配");
        let previewUrl: string;
        if (metadata.source === "platform-preset") {
          const query = new URLSearchParams({ presetId: metadata.presetId!, revision: String(metadata.presetRevision) });
          const response = await fetch(`/api/storyboard/presets?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
          const data = await response.json();
          if (!response.ok || !data.preset?.previewUrl) throw new Error("预设暂不可用");
          previewUrl = data.preset.previewUrl;
        } else if (!metadata.storageKey && metadata.historyRecordId) {
          const response = await fetch(`/api/storyboard/visual-assets?recordId=${encodeURIComponent(metadata.historyRecordId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
          const data = await response.json();
          if (!response.ok || !data.reference?.previewUrl) throw new Error("原生成记录暂不可用");
          previewUrl = data.reference.previewUrl;
        } else {
          previewUrl = (await readOwnedStoryboardImage({ assetId: metadata.assetId })).url;
        }
        return { ...metadata, projectId: isReferenceSessionId(projectId) ? undefined : projectId, previewUrl } as DrawerVisualAsset;
      } catch { return null; }
    })).then(results => {
      if (!active || !scopeMountedRef.current || runRef.current.id !== projectId) return;
      const restored = results.filter((item): item is DrawerVisualAsset => item !== null);
      setVisualAssetCandidates(current => [...restored, ...current.filter(item => !restored.some(next => next.assetId === item.assetId))]);
      const missing = results.length - restored.length;
      if (missing) setVisualAssetError(`${missing}项候选原图暂不可读取，项目记录和提示词仍保留；可刷新资产再次查询，不会重新生成。`);
    });
    return () => { active = false; };
  }, [readOwnedStoryboardImage, run.id, run.visualAssetWorkspace?.candidates, token, visualAssetLoading]);

  const updateAssetAttempts = useCallback((attempts: StoryboardAssetAttempt[]) => {
    writeStoryboardAssetAttempts(window.localStorage, userId, attempts);
    setPendingAssetAttempts(attempts);
  }, [userId]);
  useEffect(() => {
    const refresh = () => {
      try { setPendingAssetAttempts(readStoryboardAssetAttempts(window.localStorage, userId)); }
      catch { setVisualAssetError("资产原请求记录无法读取，请核对历史状态；已阻止新生成"); }
    };
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [userId]);

  const recoverPendingAssets = useCallback(async () => {
    if (visualAssetGenerationRef.current || !token) return;
    const owner = userId + "\0" + token;
    const stillOwned = () => scopeMountedRef.current && imageDownloadOwnerRef.current === owner;
    if (!stillOwned()) return;
    const operation = Symbol("asset-delivery-recovery");
    visualAssetGenerationRef.current = operation; setVisualAssetGenerating(true); setVisualAssetError("");
    try {
      const attempts = readStoryboardAssetAttempts(window.localStorage, userId);
      for (const attempt of attempts) {
        if (!stillOwned()) return;
        const originalContextId = attempt.referenceSessionId || attempt.projectId!;
        const query = new URLSearchParams({ clientIdempotencyKey: attempt.clientIdempotencyKey, clientTraceId: attempt.clientTraceId, surface: "storyboard-workbench" });
        const readReceipt = async (): Promise<ImageDeliveryRecoveryStatus> => {
          const response = await fetch(`/api/image/status?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
          const receipt = await response.json() as ImageDeliveryRecoveryStatus;
          if (!response.ok) throw new Error(receipt.message || "原资产请求查询失败，未重新生成");
          return receipt;
        };
        let receipt = await readReceipt();
        if (!stillOwned()) return;
        if (receipt.state === "provider_completed_pending_delivery" && receipt.canRecover === true) {
          const body = imageDeliveryRecoveryRequest(receipt, { ...attempt, historySurface: "storyboard-workbench",
            referenceUsage: attempt.restyle ? "character-restyle" : attempt.role === "character" || attempt.role === "pet" ? "character-identity" : "general" });
          if (!body) throw new Error("原结果的恢复快照不完整或不匹配，已保留原请求；不会重新生成。");
          // This is the original key's persistence recovery, never a fresh
          // provider submission. The server rechecks checkpoint and lease.
          const resumed = await fetch("/api/image/generate", { method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE },
            body: JSON.stringify(body), signal: AbortSignal.timeout(240_000) });
          const result = await resumed.json() as { error?: string; message?: string };
          if (!stillOwned()) return;
          if (!resumed.ok) throw new Error(result.error || result.message || "原结果保存仍未完成，已保留原请求；请稍后查询。");
          receipt = await readReceipt();
          if (!stillOwned()) return;
        }
        if (receipt.state === "completed" && receipt.deliveryReady && (receipt.assetId || receipt.recordId)) {
          let previewUrl = ""; let storageKey: string | undefined;
          if (receipt.assetId) { const owned = await readOwnedStoryboardImage({ assetId: receipt.assetId }); previewUrl = owned.url; storageKey = owned.storageKey; }
          else {
            const resolved = await fetch(`/api/storyboard/visual-assets?recordId=${encodeURIComponent(receipt.recordId!)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
            const data = await resolved.json() as { reference?: { previewUrl?: string }; error?: string };
            if (!resolved.ok || !data.reference?.previewUrl) throw new Error(data.error || "原资产图片暂不可读取，保留原请求");
            previewUrl = data.reference.previewUrl;
          }
          const candidate: DrawerVisualAsset = { assetId: receipt.assetId || `generated_${receipt.recordId}`, planId: attempt.planId, role: attempt.role,
            name: attempt.name, prompt: attempt.prompt, tags: attempt.tags, customCategory: attempt.customCategory, previewUrl, storageKey, historyRecordId: receipt.recordId,
            derivedFromAssetId: attempt.derivedFromAssetId, identityState: attempt.identityState,
            modelId: attempt.modelId, modelName: attempt.modelName, quotedPrice: attempt.quotedPrice, projectId: attempt.projectId, createdAt: attempt.createdAt, saved: false };
          if (!stillOwned()) return;
          const candidateForProject = (project: WorkbenchRun) => project.directorIntake && receipt.recordId
            ? { ...candidate, assetId: `generated_${receipt.recordId}`, storageKey: undefined } : candidate;
          if (contextReadyRef.current && runRef.current.id === originalContextId) {
            const next = rememberVisualAssetCandidate(candidateForProject(runRef.current), originalContextId);
            if (!await saveVisualAssetContext(next, true)) throw new Error("原图已找回，但项目候选保存未确认；原请求保留，请再次查询，不会重新生成。");
          } else {
            // The pending ledger is per user. Recover a different project's
            // result into that owned project, never into the currently open one.
            const original = await restoreVisualAssetContext(attempt.referenceSessionId ? { kind: "reference-session", referenceSessionId: attempt.referenceSessionId } : { kind: "project", projectId: attempt.projectId! });
            if (!stillOwned()) return;
            if (!original || original.id !== originalContextId) throw new Error("原项目暂不可读取，已保留资产请求；不会绑定到当前项目。");
            const restoredNext = withVisualAssetCandidate(original, candidateForProject(original));
            const restoredReference = restoredReferenceContextsRef.current.get(original);
            if (restoredReference) restoredReferenceContextsRef.current.set(restoredNext, restoredReference);
            if (!await saveVisualAssetContext(restoredNext, true)) throw new Error("原项目候选保存未确认，已保留原请求。");
          }
          if (!stillOwned()) return;
          updateAssetAttempts(readStoryboardAssetAttempts(window.localStorage, userId).filter(item => item.clientIdempotencyKey !== attempt.clientIdempotencyKey));
          setNotice(runRef.current.id === originalContextId ? "原资产结果已恢复并保存到当前项目，未重新生成；请预览后选用" : "原资产结果已保存回原项目，未更改当前项目；请回到原页面查看参考候选。");
        } else if ((receipt.state === "rejected" && receipt.canResubmit === true) || receipt.state === "expired") {
          updateAssetAttempts(readStoryboardAssetAttempts(window.localStorage, userId).filter(item => item.clientIdempotencyKey !== attempt.clientIdempotencyKey));
          setVisualAssetError(receipt.message || "原请求终态已确认；需要时可手动重新生成");
        } else { setVisualAssetError(receipt.message || "原资产请求仍在确认中，请稍后查询；不会重复生成"); }
      }
    } catch (error) { if (stillOwned()) setVisualAssetError(error instanceof Error ? error.message : "原请求查询失败，已保留请求编号"); }
    finally {
      if (visualAssetGenerationRef.current === operation) {
        visualAssetGenerationRef.current = false;
        if (scopeMountedRef.current) setVisualAssetGenerating(false);
      }
    }
  }, [restoreVisualAssetContext, saveVisualAssetContext, readOwnedStoryboardImage, rememberVisualAssetCandidate, token, updateAssetAttempts, userId]);

  const resolveVisualAssetUrls = useCallback(async (plan?: StoryboardVisualAssetPlan): Promise<VisualAssetUrl[]> => {
    if (plan?.mode !== "selected") return [];
    const urls = await Promise.all(plan.assets.map(async asset => {
      if (!asset.source) return null;
      try {
        if (asset.source.kind === "platform-preset") {
          if (!asset.source.presetId || !asset.source.presetRevision) return null;
          const query = new URLSearchParams({ presetId: asset.source.presetId, revision: String(asset.source.presetRevision) });
          const { response, data } = await fetchStoryboardJson<{ preset?: StoryboardPresetPublic }>(
            `/api/storyboard/presets?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
          return response.ok && data.preset?.previewUrl ? { assetId: asset.source.assetId, previewUrl: data.preset.previewUrl } : null;
        }
        if (!asset.source.storageKey && /^[a-f0-9]{64}$/u.test(asset.source.historyRecordId || "")) {
          const { response, data } = await fetchStoryboardJson<{ reference?: { previewUrl?: string } }>(
            `/api/storyboard/visual-assets?recordId=${asset.source.historyRecordId}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
          if (!response.ok || !data.reference?.previewUrl) return null;
          return { assetId: asset.source.assetId, previewUrl: data.reference.previewUrl };
        }
        const image = await readOwnedStoryboardImage(asset.source);
        return { assetId: asset.source.assetId, storageKey: image.storageKey, previewUrl: image.url };
      } catch { return null; }
    }));
    return urls.filter((item): item is NonNullable<typeof item> => item !== null);
  }, [readOwnedStoryboardImage, token]);

  /** The authenticated original-receipt endpoint verifies the immutable submitted prompt. */
  const verifyPlannedDirectorReferences = useCallback(async (): Promise<() => void> => {
    const before = runRef.current;
    if (resolveStoryboardExecutionMode(before) !== "reference" || before.directorIntake?.phase !== "planned") return () => undefined;
    const owner = imageDownloadOwnerRef.current;
    const planFingerprint = storyboardProductionPlanFingerprint(before);
    const sourceFingerprint = storyboardProductionAssetFingerprint(before);
    const bindings = collectStoryboardDirectorReferenceBindings(before, before.directorIntake.input, "workbench");
    const assertCurrent = () => {
      const latest = runRef.current;
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || imageDownloadOwnerRef.current !== owner
        || latest.id !== before.id || storyboardProductionPlanFingerprint(latest) !== planFingerprint
        || storyboardProductionAssetFingerprint(latest) !== sourceFingerprint) throw new Error("角色、提示词、项目或登录身份已改变，请重新确认本次生成。");
    };
    assertCurrent();
    if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(before), true)) throw new Error("角色确认尚未保存，本次未提交生成。");
    assertCurrent();
    const selected = before.visualAssetPlan?.assets.filter(asset => hasDirectorSelectedImage(before.directorIntake!, asset)) || [];
    if (selected.length && before.visualAssetPlan) {
      const urls = await resolveVisualAssetUrls({ ...before.visualAssetPlan, assets: selected, defaultAssetIds: undefined });
      assertCurrent();
      if (urls.length !== selected.length) throw new Error("已选参考图无法读取或版本已变化，请从图库重新选择。本次未提交生成。");
    }
    for (const binding of bindings) {
      const response = await fetch(`/api/storyboard/director-assets/original?projectId=${encodeURIComponent(before.id)}&assetId=${encodeURIComponent(binding.assetId)}`,
        { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json() as { candidate?: DrawerVisualAsset; error?: string };
      assertCurrent();
      const candidate = data.candidate;
      const local = before.visualAssetWorkspace?.candidates.find(item => item.planId === binding.assetId && item.assetId === binding.sourceAssetId);
      if (!response.ok || !candidate || candidate.projectId !== before.id || candidate.planId !== binding.assetId
        || candidate.assetId !== binding.sourceAssetId || candidate.historyRecordId !== binding.historyRecordId || candidate.role !== binding.role
        || candidate.storageKey !== undefined || !candidate.previewUrl?.trim() || candidate.prompt !== local?.prompt) {
        throw new Error(data.error || "角色参考图的原生成回执与当前确认不一致，请核对原图后继续；本次未提交生成。");
      }
    }
    return assertCurrent;
  }, [resolveVisualAssetUrls, saveStoryboardProject, token]);

  const generateVisualAsset = useCallback(async (rawInput: DrawerVisualAssetInput, batch?: VisualAssetBatchAuthorization): Promise<DrawerVisualAsset | null> => {
    if (initialReferenceBlockedRef.current.has(imageDownloadOwnerRef.current + "\0" + runRef.current.id)) { setVisualAssetError("上次参考采用保存结果尚未确认，请刷新读取原项目核对；图片已保留，请勿重复生成。"); return null; }
    if (!contextReadyRef.current || navigationRef.current) { setVisualAssetError("请先选择并加载项目，再生成参考图。"); return null; }
    if (visualAssetGenerationRef.current || !token || visualAssetBatchRef.current && visualAssetBatchRef.current !== batch) return null;
    try {
      const pending = readStoryboardAssetAttempts(window.localStorage, userId);
      if (pending.some(item => (item.projectId || item.referenceSessionId) === runRef.current.id)) { setPendingAssetAttempts(pending); setVisualAssetError("原资产请求结果仍待确认，请先点击查询原请求；本次未提交"); return null; }
    } catch { setVisualAssetError("无法确认资产原请求记录，已阻止新生成"); return null; }
    const model = referenceImageModel;
    let input: DrawerVisualAssetInput;
    try { input = storyboardFirstThreeViewInput(rawInput, rawInput.threeView?.petState, rawInput.threeView?.sourceAssetId); }
    catch (error) { setVisualAssetError(error instanceof Error ? error.message : "参考身份未确认，本次未提交。"); return null; }
    if ((runRef.current.visualAssetWorkspace?.candidates.length || 0) >= 32) { setVisualAssetError("本项目已有32项候选，请使用新项目继续生成；已有候选均已保留。"); return null; }
    if (!model || visualAssetGenerationIssue || !input.prompt.trim()) {
      setVisualAssetError(visualAssetGenerationIssue || "请先选择可用的生图模型并填写资产提示词"); return null;
    }
    const referenceCount = input.threeView?.sourceAssetId ? 1 : 0;
    const price = storyboardImagePrice(model, referenceImageResolution, referenceCount);
    if (!Number.isFinite(price) || price < 0) { setVisualAssetError("资产生成报价尚未确认，本次未提交"); return null; }
    const requestedResolution = readReferenceImageSettings(runRef.current).resolution;
    if (requestedResolution !== referenceImageResolution) { setVisualAssetError(`当前模型不支持所选${requestedResolution}，请选择兼容模型或清晰度；本次未提交。`); return null; }
    const sourceAsset = input.threeView?.sourceAssetId ? runRef.current.visualAssetPlan?.assets.find(asset => asset.id === input.planId) : undefined;
    const sourceCandidate = sourceAsset ? selectedVisualAssetCandidate(sourceAsset, visualAssetCandidates, runRef.current.id) : undefined;
    if (input.threeView?.sourceAssetId) {
      if (!sourceAsset?.source || sourceAsset.role !== input.role || !["character", "pet"].includes(input.role)
        || (sourceAsset.source.assetId !== input.threeView.sourceAssetId && sourceCandidate?.assetId !== input.threeView.sourceAssetId)) {
        setVisualAssetError("所选身份参考的归属或采用状态未确认；可取消使用已有图，直接依据身份描述生成参考图。本次未提交。"); return null;
      }
      const capabilities = getImageModelCapabilities(model);
      if (!capabilities.supportsReferenceInput || capabilities.maxReferenceImages < 1) { setVisualAssetError("当前模型不能接收身份参考图，请选择兼容模型，或取消使用已有图直接生成。"); return null; }
    }
    const legacyTurnaround = runRef.current.directorIntake?.phase === "assets";
    const restyle = Boolean(sourceAsset && input.threeView && !legacyTurnaround);
    const layoutMode = legacyTurnaround ? "turnaround" : runRef.current.highEnergyDirector ? "front" : "auto";
    const basePrompt = input.threeView ? buildStoryboardThreeViewPrompt(input.role as "character" | "pet", input.threeView.petState, input.prompt, Boolean(sourceAsset), layoutMode) : input.prompt.trim();
    // New wardrobe instructions must not be contradicted by the old outfit in identityLock.
    const identityLock = restyle ? undefined : sourceAsset?.identityLock?.trim();
    const generationPrompt = identityLock ? `${basePrompt}\n身份锁定：${identityLock}；除允许变化外保持一致。` : basePrompt;
    const sourceIdentity = sourceAsset ? JSON.stringify(sourceAsset.source) : undefined;
    if (batch) {
      if (visualAssetBatchRef.current !== batch || batch.runId !== runRef.current.id || batch.modelId !== readReferenceImageSettings(runRef.current).modelId
        || batch.resolution !== effectiveImageResolution(model, readReferenceImageSettings(runRef.current).resolution) || batch.ratio !== readReferenceImageSettings(runRef.current).ratio
        || batch.isCurrent && !batch.isCurrent() || Number((batch.price + batch.referenceUnitPrice * referenceCount).toFixed(8)) !== price || batch.inputs.get(input.planId) !== JSON.stringify(input) || batch.started.has(input.planId)) {
        setVisualAssetError("资产批次参数已变化，剩余资产未提交，请重新确认"); return null;
      }
      batch.started.add(input.planId);
    }
    visualAssetGenerationRef.current = true;
    setVisualAssetGenerating(true); setVisualAssetError("");
    try {
      const runId = runRef.current.id;
      const frozenRatio = batch?.ratio || readReferenceImageSettings(runRef.current).ratio;
      const frozenResolution = batch?.resolution || referenceImageResolution;
      const referenceUrls = sourceAsset ? await resolveVisualAssetUrls({ mode: "selected", assets: [sourceAsset] }) : [];
      if (sourceAsset && (referenceUrls.length !== 1 || referenceUrls[0].assetId !== sourceAsset.source?.assetId
        || JSON.stringify(runRef.current.visualAssetPlan?.assets.find(asset => asset.id === input.planId)?.source) !== sourceIdentity)) {
        throw new Error("当前主图的归属、可读性或选用状态未确认，本次未提交参考图。");
      }
      if (!await saveVisualAssetContext(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("当前项目未保存确认，本次未提交资产生成");
      if (batch?.isCurrent && !batch.isCurrent()) throw new Error("连续制作已暂停或输入已改变，本项未提交。");
      if (!scopeMountedRef.current || !contextReadyRef.current || runRef.current.id !== runId || readReferenceImageSettings(runRef.current).modelId !== model.id || readReferenceImageSettings(runRef.current).ratio !== frozenRatio
        || effectiveImageResolution(model, readReferenceImageSettings(runRef.current).resolution) !== frozenResolution || storyboardImagePrice(model, frozenResolution, referenceCount) !== price
        || sourceAsset && JSON.stringify(runRef.current.visualAssetPlan?.assets.find(asset => asset.id === input.planId)?.source) !== sourceIdentity) {
        throw new Error("项目、模型、画幅或报价已改变，本次未提交资产生成，请重新确认");
      }
      const clientTraceId = `visual_asset_trace_${crypto.randomUUID()}`;
      const attempt: StoryboardAssetAttempt = { ...(referenceOnly ? { referenceSessionId: runId } : { projectId: runId }), planId: input.planId, role: input.role, name: input.name.trim(), prompt: generationPrompt,
        derivedFromAssetId: sourceAsset?.source?.assetId, ...(restyle ? { restyle: true as const } : {}), identityState: input.threeView?.petState,
        tags: input.tags, customCategory: input.customCategory,
        modelId: model.id, modelName: storyboardImageModelName(model), resolution: frozenResolution, ratio: frozenRatio, quotedPrice: price,
        clientTraceId, clientIdempotencyKey: `visual_asset_key_${crypto.randomUUID()}`, createdAt: new Date().toISOString() };
      // Persist and read back before dispatch. Timeout, parsing errors and reload retain this exact request.
      const priorAttempts = readStoryboardAssetAttempts(window.localStorage, userId);
      if (priorAttempts.some(item => (item.projectId || item.referenceSessionId) === runId)) {
        throw new Error("本项目已有待确认的参考图，请先查询原请求。");
      }
      updateAssetAttempts([...priorAttempts, attempt]);
      const response = await fetch("/api/image/generate", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE }, signal: AbortSignal.timeout(320_000),
        body: JSON.stringify({ prompt: input.threeView ? generationPrompt : buildVisualAssetPrompt(input.role, generationPrompt), mode: "local", modelId: model.id,
          style: "", aspectRatio: attempt.ratio, resolution: attempt.resolution, referenceImageUrls: referenceUrls.map(item => item.previewUrl),
          ...(sourceAsset?.source?.kind === "platform-preset" ? { presetReferences: [
            { presetId: sourceAsset.source.presetId, revision: sourceAsset.source.presetRevision, referenceIndex: 0 },
          ] } : {}),
          referenceUsage: restyle ? "character-restyle" : input.role === "character" || input.role === "pet" ? "character-identity" : "general",
          clientTraceId, clientIdempotencyKey: attempt.clientIdempotencyKey, noRetry: true,
          strictSingleSubmit: true, clientNodeId: `${runId}-${input.planId}`,
          clientNodeTitle: `${visualAssetRoleLabel(input.role)}视觉资产`, historySurface: "storyboard-workbench" }),
      });
      const data = await response.json() as { images?: Array<{ url?: string; assetId?: string; storageKey?: string; recordId?: string }>; recordId?: string; error?: string; code?: string; upstreamCalled?: boolean; billed?: boolean; taskSubmitted?: boolean; state?: string; canResubmit?: boolean };
      const generated = data.images?.[0];
      if (!response.ok && assetAttemptWasNotAccepted(data)) updateAssetAttempts(readStoryboardAssetAttempts(window.localStorage, userId).filter(item => item.clientIdempotencyKey !== attempt.clientIdempotencyKey));
      if (!response.ok || !generated?.url) throw new Error(data.error || "资产生成没有取得可预览结果，请查询原任务，不要重复提交");
      if (!scopeMountedRef.current || !contextReadyRef.current || runRef.current.id !== runId) throw new Error("当前项目已切换，生成结果保留在原任务历史中");
      const recordId = String(generated.recordId || data.recordId || "").trim();
      const permanentId = String(generated.assetId || "").trim();
      if (!permanentId && !/^[a-f0-9]{64}$/u.test(recordId)) throw new Error("图片返回但生成记录未确认，请保留原请求并查询状态");
      if (runRef.current.directorIntake && !/^[a-f0-9]{64}$/u.test(recordId)) throw new Error("角色图片的生成历史尚未确认，请查询原任务；本次不会重新生成。");
      const candidate: DrawerVisualAsset = { assetId: runRef.current.directorIntake ? `generated_${recordId}` : permanentId || `generated_${recordId}`, planId: input.planId,
        previewUrl: generated.url, role: input.role, name: input.name.trim(), prompt: generationPrompt, tags: input.tags, customCategory: input.customCategory,
        derivedFromAssetId: attempt.derivedFromAssetId, identityState: attempt.identityState,
        historyRecordId: recordId || undefined, storageKey: runRef.current.directorIntake ? undefined : generated.storageKey, projectId: referenceOnly ? undefined : runId,
        modelId: model.id, modelName: storyboardImageModelName(model), quotedPrice: price, createdAt: new Date().toISOString(), saved: false };
      const next = rememberVisualAssetCandidate(candidate, runId);
      if (!await saveVisualAssetContext(createStoryboardPersistenceSnapshot(next), true)) throw new Error("图片已生成，但项目候选保存未确认；原请求已保留，请查询原请求，不要重新生成。");
      if (!scopeMountedRef.current || runRef.current.id !== runId) throw new Error("结果已保存到原项目，请回到原项目查看。");
      updateAssetAttempts(readStoryboardAssetAttempts(window.localStorage, userId).filter(item => item.clientIdempotencyKey !== attempt.clientIdempotencyKey));
      setNotice("资产候选已生成，请预览后选用；尚未应用或加入资产库");
      return candidate;
    } catch (error) { setVisualAssetError(error instanceof Error ? error.message : "资产生成状态待确认，请查询原任务"); return null; }
    finally { visualAssetGenerationRef.current = false; setVisualAssetGenerating(Boolean(visualAssetBatchRef.current)); }
  }, [readReferenceImageSettings, referenceImageModel, referenceImageResolution, visualAssetGenerationIssue, rememberVisualAssetCandidate, saveVisualAssetContext, token, updateAssetAttempts, userId, referenceOnly, resolveVisualAssetUrls, visualAssetCandidates]);

  const generateVisualAssets = useCallback(async (inputs: DrawerVisualAssetInput[]) => {
    if (!contextReadyRef.current || navigationRef.current) return [];
    if (visualAssetGenerationIssue) { setVisualAssetError(visualAssetGenerationIssue); return []; }
    if (visualAssetBatchRef.current || visualAssetGenerationRef.current || !referenceImageModel || referenceImageSelectionIssue) return [];
    let frozen: DrawerVisualAssetInput[];
    try { frozen = structuredClone(inputs).map(input => storyboardFirstThreeViewInput(input, input.threeView?.petState, input.threeView?.sourceAssetId)); }
    catch (error) { setVisualAssetError(error instanceof Error ? error.message : "参考身份未确认，本次未提交。"); return []; }
    const frozenSettings = readReferenceImageSettings(runRef.current);
    if (frozenSettings.resolution !== referenceImageResolution) { setVisualAssetError("请确认当前模型支持的参考图清晰度；本次未提交。"); return []; }
    if (!frozen.length || frozen.length > 16 || new Set(frozen.map(item => item.planId)).size !== frozen.length
      || frozen.some(item => !item.name.trim() || !item.prompt.trim())) return [];
    const price = storyboardImagePrice(referenceImageModel, referenceImageResolution);
    if (!Number.isFinite(price) || price < 0) return [];
    const batch: VisualAssetBatchAuthorization = { runId: runRef.current.id, modelId: referenceImageModel.id, resolution: referenceImageResolution,
      ratio: readReferenceImageSettings(runRef.current).ratio, price, referenceUnitPrice: referenceImageModel.referenceImageUnitPrice ?? 0, inputs: new Map(frozen.map(item => [item.planId, JSON.stringify(item)])), started: new Set() };
    visualAssetBatchRef.current = batch; setVisualAssetGenerating(true);
    const results: (DrawerVisualAsset | null)[] = [];
    try {
      for (const input of frozen) { const result = await generateVisualAsset(input, batch); results.push(result); if (!result) break; }
      return results;
    } finally { visualAssetBatchRef.current = null; setVisualAssetGenerating(false); }
  }, [readReferenceImageSettings, referenceImageModel, referenceImageResolution, referenceImageSelectionIssue, visualAssetGenerationIssue, generateVisualAsset]);

  const openVisualAssetStudio = useCallback(async (slotId?: string, slotDrafts?: StoryboardVisualAssetDraft[]) => {
    if (!contextReadyRef.current || navigationRef.current || visualAssetGenerationRef.current || visualAssetMutationRef.current || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size) return;
    navigationRef.current = true; setNavigating(true);
    try {
      if (slotId && !runRef.current.visualAssetWorkspace?.drafts.some(draft => draft.planId === slotId) && !runRef.current.visualAssetPlan?.assets.some(asset => asset.id === slotId)) {
        if (!slotDrafts?.some(draft => draft.planId === slotId)) throw new Error("参考位置不存在，请重新选择。");
        const current = runRef.current;
        const workspace = normalizeStoryboardVisualAssetWorkspace({ ...current.visualAssetWorkspace, drafts: slotDrafts, candidates: current.visualAssetWorkspace?.candidates || [] })!;
        const next = { ...current, visualAssetWorkspace: workspace };
        runRef.current = next; setRun(next);
      }
      const snapshot = createStoryboardPersistenceSnapshot(runRef.current);
      const fingerprint = JSON.stringify(snapshot);
      if (!await saveStoryboardProject(snapshot, true)) throw new Error("项目未保存成功，仍留在当前工作台，请重试。");
      if (!scopeMountedRef.current || runRef.current.id !== snapshot.id || JSON.stringify(createStoryboardPersistenceSnapshot(runRef.current)) !== fingerprint) throw new Error("项目内容已变化，请重新打开角色参考。");
      // Navigation suspends the normal save acknowledgment. Advance only this editor's own
      // recovery copy, after the cloud has confirmed the unchanged project and slot.
      const key = recoveryKeyRef.current;
      if (key && !recoveryOverwriteBlockedRef.current && lastRecoveryWriteRef.current === key + "\0" + snapshot.id) {
        const savedBase = storyboardRecoveryContentFingerprint(snapshot);
        try {
          writeStoryboardRecovery(sessionStorage, key, snapshot, savedBase);
          confirmedRecoveryBaseRef.current = savedBase;
        } catch {
          // Cloud save was confirmed. Leave a full or read-only session store untouched.
        }
      }
      router.push('/storyboard-workbench/visual-assets?projectId=' + encodeURIComponent(snapshot.id) + (slotId ? '&slotId=' + encodeURIComponent(slotId) : ''));
    } catch (error) { setNotice(error instanceof Error ? error.message : "未能打开角色参考"); navigationRef.current = false; setNavigating(false); }
  }, [router, saveStoryboardProject]);

  const selectVisualAssetMode = useCallback(async (mode: "off" | "selected", continuity?: boolean): Promise<boolean> => {
    if (!contextReadyRef.current || navigationRef.current) return false;
    if (visualAssetMutationRef.current || visualAssetGenerationRef.current || referenceUploadOperationRef.current || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size || boardExportLocksRef.current.size) return false;
    const current = runRef.current;
    const owner = userId + "\0" + token;
    const sameContext = () => scopeMountedRef.current && runRef.current.id === current.id && imageDownloadOwnerRef.current === owner;
    const unresolvedCards = mode === "off" ? current.cards.filter((card) => unresolvedVisualAssetBindingIds(card, current.visualAssetPlan).length) : [];
    if (unresolvedCards.length) {
      setNotice(`分段 ${unresolvedCards.map((card) => card.order).join("、")} 的旧视觉资产参考图缺少归属记录，无法安全区分自动参考与手动上传；请重新确认或手动清除参考图后再切换普通模式。原模式与参考图已保留`);
      return false;
    }
    const next: WorkbenchRun = {
      ...current,
      updatedAt: Date.now(),
      executionMode: mode === "selected" ? "reference" : "ordinary",
      smartContinuity: continuity ?? current.smartContinuity,
      visualAssetPlan: mode === "selected"
        ? { ...current.visualAssetPlan, mode: "selected", assets: current.visualAssetPlan?.assets || [] }
        : { ...current.visualAssetPlan, mode: "off", assets: current.visualAssetPlan?.assets || [] },
      // Switching back to ordinary mode removes only references owned by this
      // visual-asset plan. Manually uploaded references stay on their cards.
      cards: mode === "off"
        ? current.cards.map((card) => suspendVisualAssetBindings(card, current.visualAssetPlan))
        : current.cards,
    };
    runRef.current = next;
    setRun(next);
    visualAssetMutationRef.current = true;
    setVisualAssetSaving(true);
    const revertMode = () => ({ ...rollbackVisualAssetMode(runRef.current, current, next),
      smartContinuity: current.smartContinuity, executionMode: current.executionMode });
    let saved = false;
    try { saved = await saveStoryboardProject(createStoryboardPersistenceSnapshot(next), true); }
    catch { /* Keep the unconfirmed transition out of the success path. */ }
    finally { if (scopeMountedRef.current && runRef.current.id === current.id) { visualAssetMutationRef.current = false; setVisualAssetSaving(false); } }
    if (!sameContext()) {
      if (scopeMountedRef.current && runRef.current.id === current.id) { const restored = revertMode(); runRef.current = restored; setRun(restored); }
      return false;
    }
    if (!saved) {
      const restored = revertMode();
      runRef.current = restored;
      setRun(restored);
      setNotice("模式切换未保存确认，已恢复原模式和参考图；请稍后重试");
      return false;
    }
    if (mode === "selected") {
      setNotice("请上传或生成角色图，确认后可选择各段出场的角色。");
    } else {
      setNotice(next.smartContinuity ? "已关闭角色参考，保留分镜衔接。" : "已切换到普通生成，手动参考图已保留。");
    }
    return true;
  }, [saveStoryboardProject, token, userId]);

  useEffect(() => {
    if (!storageReady || !token) return;
    let active = true;
    const inspectionOwner = userId + "\0" + token;
    const inspectionRunId = runRef.current.id;
    const controllers = new Set<AbortController>();

    const inspectionStarts = new Map<string, number>();
    const inspectActiveImages = async () => {
      const candidates = runRef.current.cards.filter((card) => (
        !imageSubmissionsRef.current.has(card.id)
        && !card.imageWaitStopped
        && !isCompletedInlineImageReceipt(card)
        && !isUnavailableCompletedStoryboardImage(card)
        && (card.imageStatus === "running"
          || card.imageStatus === "queued"
          || card.imageRetryBlocked === true)
      ));
      await Promise.all(candidates.map(async (card) => {
        if (!active || imageStatusChecksRef.current.has(card.id)) return;
        const requestId = String(card.imageClientRequestId || "").trim();
        const traceId = deriveStoryboardImageTraceId(card);
        const operation = Symbol("image-status-inspection");
        imageInspectionVersionsRef.current.set(card.id, operation);
        const isCurrentInspection = (current = runRef.current) => active && scopeMountedRef.current && contextReadyRef.current
          && !navigationRef.current && imageDownloadOwnerRef.current === inspectionOwner && current.id === inspectionRunId
          && imageInspectionVersionsRef.current.get(card.id) === operation
          && current.cards.some(item => item.id === card.id && String(item.imageClientRequestId || "").trim() === requestId
            && deriveStoryboardImageTraceId(item) === traceId && item.imageClientRequestFingerprint === card.imageClientRequestFingerprint
            && item.imageAttemptOrdinal === card.imageAttemptOrdinal && item.imageSubmittedAt === card.imageSubmittedAt
            && !item.imageWaitStopped && item.imageStatus === card.imageStatus && item.imageRecordId === card.imageRecordId);
        const patchInspection = (patch: Partial<WorkbenchCard>) => patchCard(card.id, patch, undefined, isCurrentInspection);
        if (!requestId || !traceId) {
          patchInspection({
            imageStatus: "failed",
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageWaitStopped: true,
            imageError: "原生图任务缺少可核验的请求号，已锁定重试；不会自动重新生成。",
          });
          return;
        }
        const previousStart = inspectionStarts.get(requestId);
        const started = previousStart ?? Math.min(Date.now(), Number(card.imageSubmittedAt) || Date.now());
        inspectionStarts.set(requestId, started);
        // The status endpoint settles expired holds on read. Always perform the
        // final query before pausing, with a short margin for the initial save.
        const lastCheck = Date.now() - started >= 15 * 60_000 + 10_000 && !card.imageRecoveryReady;
        imageStatusChecksRef.current.set(card.id, operation);
        const controller = new AbortController();
        controllers.add(controller);
        try {
          const status = await inspectStoryboardImageAttempt(card, controller.signal);
          if (!isCurrentInspection() || !status) return;
          // Keep newer notices from other shots. The card now reports its own terminal result.
          if (status.state === "completed" || status.state === "expired"
            || (status.state === "rejected" && status.canResubmit === true && status.sameKeyCanResubmit === false)) {
            setNotice(current => clearResolvedShotNotice(current, card.order));
          }
          if (status.state === "rejected" && status.canResubmit === true && status.sameKeyCanResubmit === false) {
            const snapshot = card.imageRequestSnapshot;
            if (isStoryboardImageRequestSnapshot(snapshot)) {
              clearBrowserClientAttempt(`storyboard-image:${snapshot.runId}:${snapshot.cardId}`, requestId);
            }
            patchInspection({
              imageStatus: status.code === "STORYBOARD_IMAGE_STOPPED" ? "cancelled" : "failed",
              imageClientRequestId: undefined,
              imageClientTraceId: undefined,
              imageClientRequestFingerprint: undefined,
              imageRequestSnapshot: undefined,
              imageRecoveryReady: false,
              imageRetryBlocked: false,
              imageBillingState: "not_charged",
              imageError: status.message || "本次请求已确认未被受理，可以由用户重新提交。",
            });
            return;
          }
          if (status.state === "expired" && status.generationCompleted === true && status.deliveryMode === "provider_url"
            && typeof status.recordId === "string" && /^[a-f0-9]{64}$/u.test(status.recordId)) {
            patchInspection({ ...storyboardGeneratedReceiptFields(status),
              imageRef: { schema: "generated_image_ref.v1", recordId: status.recordId },
              imageRecordId: status.recordId, imageDeliveryMode: "provider_url", ...storyboardImageUnavailablePatch("expired") });
            return;
          }
          if (status.state === "completed" && status.deliveryMode === "inline_ephemeral") {
            if (await restoreOwnedBoard(card.id, status.recordId, isCurrentInspection)) return;
            if (!isCurrentInspection()) return;
            const latest = runRef.current.cards.find(item => item.id === card.id);
            const keepMedia = Boolean(latest && latest.imageRecordId === status.recordId && latest.imageDeliveryMode === "inline_ephemeral" && latest.imageUrl?.startsWith("blob:") && ephemeralImageUrlsRef.current.has(latest.imageUrl) && latest.imageValidatedAt);
            patchInspection({ ...storyboardInlineReceiptFields(status), imageStatus: "done", imageUrl: keepMedia ? latest?.imageUrl : undefined, imageValidatedAt: keepMedia ? latest?.imageValidatedAt : undefined, imageRef: undefined, imageRecordId: status.recordId, imageDeliveryMode: "inline_ephemeral", imageRecoveryReady: false, imageRetryBlocked: !keepMedia, imageError: keepMedia ? undefined : "图片已生成且费用收据已保留；临时图片仅原页面可用，刷新后无法恢复" });
            return;
          }
          if (status.state === "completed" && status.deliveryMode === "provider_url" && status.recordId) {
            const parsed = GeneratedImageReferenceSchema.safeParse({ schema: "generated_image_ref.v1", recordId: status.recordId });
            if (parsed.success) {
              patchInspection({ ...storyboardGeneratedReceiptFields(status), imageStatus: "done", imageRef: parsed.data, imageRecordId: parsed.data.recordId, imageDeliveryMode: "provider_url", imageUrl: generatedImagePreviewUrl(parsed.data), imageValidatedAt: undefined, imageRecoveryReady: false, imageRetryBlocked: false, imageError: undefined });
              return;
            }
          }
          if (status.canRecover === true) {
            if (status.state === "completed" && status.assetId) {
              try {
                const restored = await readOwnedStoryboardImage(
                  { assetId: status.assetId },
                  card.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(runRef.current),
                );
                if (!isCurrentInspection()) return;
                patchInspection({
                  imageStatus: "done",
                  imageUrl: restored.url,
                  imageAssetId: restored.assetId,
                  imageRecordId: status.recordId, imageRef: undefined, imageDeliveryMode: undefined,
                  imageStorageKey: restored.storageKey,
                  imageWidth: restored.width,
                  imageHeight: restored.height,
                  imageValidatedAt: Date.now(),
                  imageClientTraceId: traceId,
                  imageRecoveryReady: false,
                  imageRetryBlocked: false,
                  imageError: undefined,
                });
              } catch (error) {
                patchInspection({
                  imageStatus: "running",
                  imageValidatedAt: undefined,
                  imageRecoveryReady: true,
                  imageRetryBlocked: false,
                  imageError: `${error instanceof Error ? error.message : "已完成图片暂时无法读取"}；系统正在重新获取展示地址。`,
                });
              }
              return;
            }
            if (!isStoryboardImageRequestSnapshot(card.imageRequestSnapshot)) {
              patchInspection({
                imageStatus: "failed",
                imageRecoveryReady: false,
                imageRetryBlocked: true,
                imageError: "原请求已有结果，但旧任务缺少完整记录；请求号已保留，请在历史中查看。",
              });
              return;
            }
            patchInspection({
              imageStatus: "running",
              imageClientTraceId: traceId,
              imageRecoveryReady: true,
              imageRetryBlocked: false,
              imageError: status.message || "图片已生成，系统正在自动完成保存和展示。",
            });
            return;
          }
          if (status.state === "not_found" && Date.now() - started >= 15 * 60_000) {
            // A missing response alone does not permit replay. Ask the owner-scoped
            // project endpoint to check the durable claim and wallet before unlocking.
            const result = await fetchStoryboardJson<{ project?: { document?: { cards?: WorkbenchCard[] } } }>(
              "/api/storyboard/projects?id=" + encodeURIComponent(inspectionRunId),
              { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal },
            );
            if (!isCurrentInspection()) return;
            const saved = result.response.ok && result.data.project?.document?.cards?.find(item =>
              item.id === card.id && item.imageClientRequestId === requestId && item.imageClientTraceId === traceId
              && item.imageAttemptOrdinal === card.imageAttemptOrdinal && item.imageSubmittedAt === card.imageSubmittedAt);
            if (saved && saved.imageStatus === "failed" && saved.imageRetryBlocked === false
              && saved.imageWaitStopped === true && saved.imageBillingState === "not_charged") {
              patchInspection({ imageStatus: "failed", imageRecoveryReady: false, imageRetryBlocked: false,
                imageWaitStopped: true, imageBillingState: "not_charged", imageError: saved.imageError });
              return;
            }
          }
          if (lastCheck) {
            patchInspection({ imageWaitStopped: true, imageRetryBlocked: true,
              imageError: "已核对 15 分钟，结果仍未确认。可点「查原单」继续，不会重复生图。" });
            return;
          }
          if (status.state === "processing") {
            patchInspection({
              imageStatus: "running",
              imageClientTraceId: traceId,
              imageRecoveryReady: false,
              imageRetryBlocked: true,
              imageError: status.message || "原生图任务仍在处理中；不会重复提交。",
            });
            return;
          }
          patchInspection({
            imageStatus: "failed",
            imageClientTraceId: traceId,
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageWaitStopped: status.state === "not_found" || undefined,
            imageError: status.state === "not_found" ? "尚未查到原单，已暂停自动查询。请稍后重新查单，避免重复扣费。"
              : status.providerEvidence?.transportState === "transport_error"
                ? "上游连接中断，正在核对原单，不会重复生图。"
                : status.message || "图片结果待确认，原请求已保留，不会重复提交。",
          });
        } catch (error) {
          if (!isCurrentInspection()) return;
          patchInspection({
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageWaitStopped: lastCheck || undefined,
            imageError: lastCheck ? "最后一次查询未成功，原单已保留。请点「查原单」重查。"
              : `${error instanceof Error ? error.message : "生图状态暂时无法确认"}；原请求已保留，勿重复提交。`,
          });
        } finally {
          controllers.delete(controller);
          if (imageStatusChecksRef.current.get(card.id) === operation) imageStatusChecksRef.current.delete(card.id);
        }
      }));
    };

    void inspectActiveImages();
    const timer = window.setInterval(() => { void inspectActiveImages(); }, VIDEO_POLL_INTERVAL_MS);
    return () => {
      active = false;
      controllers.forEach(controller => controller.abort());
      window.clearInterval(timer);
    };
  }, [imageCheckEpoch, inspectStoryboardImageAttempt, patchCard, readOwnedStoryboardImage, restoreOwnedBoard, run.id, storageReady, token, userId]);

  const monitorAutodlH3Lifecycle = useCallback(async (
    cardId: string,
    taskId: string,
    signal: AbortSignal,
  ) => {
    let consecutiveFailures = 0;
    while (!signal.aborted) {
      try {
        const response = await fetch(`/api/video/h3-lifecycle?taskId=${encodeURIComponent(taskId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({})) as {
          lifecycle?: AutodlH3LifecycleView;
          error?: string;
          code?: string;
        };
        if (!response.ok || !data.lifecycle) {
          throw new Error(data.error || `H3 生命周期查询失败（${response.status}）`);
        }
        consecutiveFailures = 0;
        patchCard(cardId, {
          videoLifecycle: data.lifecycle,
          videoLifecycleError: undefined,
          videoLastCheckedAt: Date.now(),
        });
        if (data.lifecycle.monitorComplete) return;
      } catch (error) {
        if (isAbortError(error) || signal.aborted) return;
        consecutiveFailures += 1;
        patchCard(cardId, {
          videoLifecycleError: error instanceof Error ? error.message : "H3 实时状态暂时不可用",
        });
      }
      try {
        await abortableDelay(
          consecutiveFailures > 0 ? Math.max(5_000, H3_LIFECYCLE_POLL_INTERVAL_MS) : H3_LIFECYCLE_POLL_INTERVAL_MS,
          signal,
        );
      } catch {
        return;
      }
    }
  }, [patchCard, token]);

  useEffect(() => {
    if (!storageReady || !token) return;
    const eligibleTaskIds = new Set<string>();
    for (const card of run.cards) {
      const taskId = String(card.videoTaskId || "");
      if (!isAutodlH3LifecycleTaskId(taskId) || card.videoLifecycle?.monitorComplete) continue;
      eligibleTaskIds.add(taskId);
      if (h3LifecyclePollControllersRef.current.has(taskId)) continue;
      const controller = new AbortController();
      h3LifecyclePollControllersRef.current.set(taskId, controller);
      void monitorAutodlH3Lifecycle(card.id, taskId, controller.signal).finally(() => {
        if (h3LifecyclePollControllersRef.current.get(taskId) === controller) {
          h3LifecyclePollControllersRef.current.delete(taskId);
        }
      });
    }
    for (const [taskId, controller] of h3LifecyclePollControllersRef.current.entries()) {
      if (eligibleTaskIds.has(taskId)) continue;
      controller.abort();
      h3LifecyclePollControllersRef.current.delete(taskId);
    }
  }, [monitorAutodlH3Lifecycle, run.cards, storageReady, token]);

  // Review archives persist only an owned COS storage key, never a temporary
  // signed URL. Re-sign it for the current user after login so a refresh keeps
  // already-generated storyboard images without exposing capabilities in the
  // public review JSON or paying for another image generation.
  useEffect(() => {
    if (!storageReady || !token) return;
    const hydrationRunId = run.id;
    const hydrationOwner = userId + "\0" + token;
    for (const card of run.cards) {
      const storageKey = String(card.imageStorageKey || "").trim();
      const hydrationKey = `${card.id}\0${String(card.imageAssetId || "")}\0${storageKey}`;
      if (!storageKey || boardExportLocksRef.current.has(card.id)
        || hydratedStoredImageKeysRef.current.has(hydrationKey)
        || hydratingStoredImagesRef.current.has(card.id)) continue;
      hydratingStoredImagesRef.current.add(card.id);
      const query = new URLSearchParams({ storageKey });
      if (card.imageAssetId) query.set("assetId", card.imageAssetId);
      void fetch(`/api/storyboard/image?${query.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      })
        .then(async (response) => {
          const data = await response.json().catch(() => ({})) as { url?: string; assetId?: string; storageKey?: string; error?: string };
          if (data.storageKey !== storageKey || card.imageAssetId && data.assetId !== card.imageAssetId) throw new Error("故事板归属标识不一致");
          if (!response.ok || !data.url) throw new Error(data.error || "故事板图片读取失败");
          const dimensions = await browserImageReady(data.url);
          const expectedAspectRatio = card.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(runRef.current);
          if (card.imageWidth && card.imageHeight && (dimensions.width !== card.imageWidth || dimensions.height !== card.imageHeight)) throw new Error("原故事板完整尺寸已变化，未替换原图。");
          if (!imageDimensionsMatchAspectRatio(dimensions.width, dimensions.height, expectedAspectRatio)) {
            throw new Error(`实际图片 ${dimensions.width}×${dimensions.height} 与 ${expectedAspectRatio} 不一致`);
          }
          if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== hydrationOwner || runRef.current.id !== hydrationRunId || !runRef.current.cards.some(item => item.id === card.id && item.imageAssetId === card.imageAssetId && item.imageStorageKey === storageKey)) return;
          patchCard(card.id, {
            imageStatus: "done", imageRecoveryReady: false, imageRetryBlocked: false,
            imageUrl: data.url,
            imageWidth: dimensions.width,
            imageHeight: dimensions.height,
            imageValidatedAt: Date.now(),
            imageError: undefined,
          });
          hydratedStoredImageKeysRef.current.add(hydrationKey);
        })
        .catch((error) => {
          hydratedStoredImageKeysRef.current.add(hydrationKey);
          if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== hydrationOwner || runRef.current.id !== hydrationRunId || !runRef.current.cards.some(item => item.id === card.id && item.imageAssetId === card.imageAssetId && item.imageStorageKey === storageKey)) return;
          patchCard(card.id, { imageStatus: "done", imageValidatedAt: undefined, imageRecoveryReady: false, imageRetryBlocked: false,
            imageError: `${error instanceof Error ? error.message : "保存的故事板暂不可读取"}；请重新读取原图，不会重新生成。` });
        })
        .finally(() => hydratingStoredImagesRef.current.delete(card.id));
    }
  }, [patchCard, run.cards, run.id, storageReady, token, userId]);

  // 切换生图模型时，失败只代表上一次模型/渠道的尝试结束，不应把卡片永久锁死。
  // 保留 Prompt、参考图和视频 Prompt，只清理本次失败产生的临时结果，让用户可以立即重试。
  const selectImageModel = useCallback((model: ImageModel) => {
    const selectionIssue = storyboardImageModelSelectionIssue(model);
    if (selectionIssue) {
      setNotice(`${storyboardImageModelName(model)} ${publicModelSelectionNotice(selectionIssue, "该生图模型")}`);
      return;
    }
    const nextRatios = supportedImageRatios(model);
    const project = runRef.current;
    if (imagePreference.current?.id !== project.id) imagePreference.current = { id: project.id, ratio: effectiveImageRatio(project) };
    const preferredRatio = imagePreference.current.ratio;
    const nextReferenceLimit = Math.min(MAX_REFERENCES, getImageModelCapabilities(model).maxReferenceImages);
    const incompatibleReferenceCards = runRef.current.cards.filter(card => {
      const count = plannedImageReferences(runRef.current, card);
      return count > nextReferenceLimit || planShot(runRef.current, card.id, nextReferenceLimit, count).blocked;
    }).length;
    setRun((current) => {
      const next = {
        ...current,
        updatedAt: Date.now(),
        imageModelId: model.id,
        // Preserve the user's chosen clarity across model switches while the new
        // model supports it; only fall back when it genuinely cannot render it.
        imageResolution: (getImageModelCapabilities(model).resolutionOptions as string[]).includes(current.imageResolution)
          ? current.imageResolution
          : preferredStoryboardImageResolution(model),
        imageRatio: preferredStoryboardRatio(preferredRatio, effectiveImageRatio(current), nextRatios),
        // Keep the last unbilled attempt visible when choosing a different model.
        cards: current.cards.map((card) => card.imageStatus === "failed" && !card.imageRetryBlocked && !card.imageRecoveryReady
          && card.imageBillingState !== "not_charged" && card.imageWaitStopped === undefined
          ? {
              ...card,
              imageStatus: "idle" as const,
              imageUrl: undefined,
              imageWidth: undefined,
              imageHeight: undefined,
              imageValidatedAt: undefined,
              imageError: undefined,
              imageModelIdUsed: undefined,
              imageModelNameUsed: undefined,
              imageClientRequestId: undefined,
              imageClientTraceId: undefined,
              imageClientRequestFingerprint: undefined,
              imageRequestSnapshot: undefined,
              imageRecoveryReady: false,
              imageRetryBlocked: false,
            }
          : card),
      };
      runRef.current = next;
      return next;
    });
    setNotice(incompatibleReferenceCards > 0
      ? `已选择 ${storyboardImageModelName(model)}；${incompatibleReferenceCards} 张卡片的参考图超过当前上限，请替换或清除后再生图`
      : project.cards.some(card => card.imageRecoveryReady)
        ? "已有分镜图正在保存，无需重新提交。"
        : compactEditor ? "" : `已选择 ${storyboardImageModelName(model)}`);
  }, [compactEditor]);

  const loadStoryboardImageFailureHistory = useCallback(async (page = 1) => {
    setImageFailureHistoryLoading(true);
    setImageFailureHistoryError("");
    try {
      const query = new URLSearchParams({ page: String(page), surface: "storyboard-workbench" });
      const response = await fetch(`/api/image-workbench/failure-history?${query.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json().catch(() => ({})) as {
        records?: StoryboardImageFailureRecord[];
        nextPage?: number | null;
        code?: string;
      };
      if (!response.ok || !Array.isArray(data.records)) {
        throw new Error(data.code === "IMAGE_FAILURE_HISTORY_MIGRATION_NOT_READY"
          ? "分镜生图失败记录服务正在准备中"
          : "分镜生图失败记录暂时无法读取");
      }
      setImageFailureHistory((current) => {
        const rows = page === 1 ? data.records! : [...current, ...data.records!];
        return [...new Map(rows.map((record) => [record.id, record])).values()]
          .sort((left, right) => right.createdAt - left.createdAt);
      });
      setImageFailureHistoryNextPage(Number.isSafeInteger(data.nextPage) ? data.nextPage! : null);
    } catch (error) {
      setImageFailureHistoryError(error instanceof Error ? error.message : "分镜生图失败记录同步失败");
    } finally {
      setImageFailureHistoryLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (historyOpen) void loadStoryboardImageFailureHistory(1);
  }, [historyOpen, loadStoryboardImageFailureHistory]);

  const prepareStoryboardImageFailureRetry = useCallback((record: StoryboardImageFailureRecord) => {
    if (!record.canLoadForRetry) {
      setNotice(record.retryBlockReason || "原任务费用尚未确认，当前不会重新提交");
      return;
    }
    const now = Date.now();
    const base = createRun(1);
    const selectedModel = imageModels.find((model) => model.id === record.publicModelId);
    const next: WorkbenchRun = {
      ...base,
      id: createId("storyboard-image-retry"),
      createdAt: now,
      updatedAt: now,
      title: `失败生图参数 · ${new Date(record.createdAt).toLocaleString("zh-CN")}`,
      imageRatio: isWorkbenchRatio(record.aspectRatio) ? record.aspectRatio : effectiveImageRatio(base),
      imageResolution: record.resolution || base.imageResolution,
      imageModelId: selectedModel?.id || base.imageModelId,
      cards: [{ ...base.cards[0], imagePrompt: record.prompt }],
    };
    runRef.current = next;
    setRun(next);
    explicitHistorySelectionRef.current = true;
    setHistoryOpen(false);
    setNotice(`已载入失败请求的 Prompt、规格和报价；${record.referenceCount ? `原请求含${record.referenceCount}张参考图，请重新上传后` : "核对后"}再点击生成，不会自动提交。`);
  }, [imageModels]);

  const archiveRunSnapshot = useCallback((reason: string) => {
    const current = runRef.current;
    if (!hasSubmittedWork(current)) return;
    const now = Date.now();
    const snapshot: WorkbenchRun = {
      ...current,
      id: createId("storyboard-snapshot"),
      updatedAt: now,
      title: `${current.title} · ${reason}`,
      cards: current.cards.map((card) => ({
        ...card,
        referenceImageUrls: [...card.referenceImageUrls],
      })),
    };
    submittedRunIdsRef.current.add(snapshot.id);
    setHistory((existing) => [snapshot, ...existing].slice(0, MAX_HISTORY));
    return saveStoryboardProject(createStoryboardPersistenceSnapshot(snapshot)).catch(() => false);
  }, [saveStoryboardProject]);

  useEffect(() => {
    if (!storageReady) return;
    const validationOwner = userId + "\0" + token;
    const validationRunId = run.id;
    for (const card of run.cards) {
      // Owned images have one recovery path: re-sign and verify their stored
      // identity above. An expired old URL must never race that fresh result.
      if (card.imageStorageKey || card.imageStatus !== "done" || !card.imageUrl || card.imageValidatedAt) continue;
      const validationKey = JSON.stringify([validationOwner, validationRunId, card.id, card.imageRecordId, card.imageUrl]);
      if (validatingImagesRef.current.has(validationKey)) continue;
      validatingImagesRef.current.add(validationKey);
      const stillCurrent = (current = runRef.current) => scopeMountedRef.current && contextReadyRef.current && imageDownloadOwnerRef.current === validationOwner
        && current.id === validationRunId && current.cards.some(item => item.id === card.id && item.imageUrl === card.imageUrl
          && item.imageRecordId === card.imageRecordId && item.imageClientRequestId === card.imageClientRequestId
          && item.imageClientRequestFingerprint === card.imageClientRequestFingerprint
          && item.imageStatus === "done" && !item.imageStorageKey && !item.imageValidatedAt);
      void browserImageReady(card.imageUrl)
        .then(({ width, height }) => {
          if (!stillCurrent()) return;
          const expectedRatio = card.imageRequestSnapshot?.aspectRatio || activeImageRatio;
          if (!imageDimensionsMatchAspectRatio(width, height, expectedRatio)) {
            patchCard(card.id, isCompletedProviderImageReceipt(card) ? {
              ...storyboardImageUnavailablePatch("unavailable"), imageWidth: width, imageHeight: height,
              imageError: `当前读取图片 ${width}×${height} 与原画幅 ${expectedRatio} 不一致；原任务与费用收据保留，请核对原结果。`,
            } : {
              imageStatus: "failed",
              imageWidth: width,
              imageHeight: height,
              imageValidatedAt: undefined,
              imageError: `实际图片 ${width}×${height} 与 ${expectedRatio} 不一致，请重新生图`,
            }, undefined, stillCurrent);
            return;
          }
          patchCard(card.id, { imageWidth: width, imageHeight: height, imageMediaState: undefined, imageRetryBlocked: false, imageValidatedAt: Date.now(), imageError: undefined }, undefined, stillCurrent);
        })
        .catch((error) => { if (stillCurrent()) patchCard(card.id, isCompletedProviderImageReceipt(card)
          ? { ...storyboardImageUnavailablePatch(error instanceof StoryboardImagePreviewError ? error.mediaState : "unavailable"),
              ...(error instanceof StoryboardImagePreviewError ? { imageError: error.message } : {}) }
          : { imageStatus: "failed", imageValidatedAt: undefined, imageError: error instanceof Error ? error.message : "图片加载失败" }, undefined, stillCurrent); })
        .finally(() => validatingImagesRef.current.delete(validationKey));
    }
  }, [patchCard, run.cards, run.id, activeImageRatio, storageReady, token, userId]);

  const saveVisualAssetSelection = useCallback(async (selected: DrawerVisualAsset[]) => {
    if (!contextReadyRef.current || navigationRef.current) return [];
    if (!token || visualAssetMutationRef.current || visualAssetGenerationRef.current) return [];
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    const beforeSourceUpdate = runRef.current;
    const contextId = beforeSourceUpdate.id;
    const projectId = referenceOnly ? "" : contextId;
    const directorAssets = Boolean(beforeSourceUpdate.directorIntake);
    let attemptedSourceUpdate: WorkbenchRun | undefined;
    try {
      const originals = directorAssets ? selected.map(candidate => directorAssetExportCandidate(beforeSourceUpdate, candidate)) : structuredClone(selected);
      const result = await saveStoryboardVisualAssetCandidates({ selected: originals.map((candidate, index) => directorAssets
        ? { ...candidate, name: selected[index].name, tags: selected[index].tags, customCategory: selected[index].customCategory } : candidate), projectId, token,
        exported: explicitlyExportedAssetsRef.current, onSaved: (candidate, original) => {
          if (directorAssets) rememberDirectorAssetExport({ ...originals.find(item => item.planId === original.planId && item.assetId === original.assetId)!, saved: true }, contextId);
          else rememberVisualAssetCandidate(candidate, contextId, original.assetId);
        } });
      attemptedSourceUpdate = runRef.current;
      const projectSaved = !result.savedNames.length || await saveVisualAssetContext(createStoryboardPersistenceSnapshot(attemptedSourceUpdate), true);
      if (!projectSaved) {
        if (runRef.current.id === beforeSourceUpdate.id) {
          const restored = rollbackVisualAssetMode(runRef.current, beforeSourceUpdate, attemptedSourceUpdate);
          runRef.current = restored; setRun(restored);
        }
        setVisualAssetError(`已保存${result.savedNames.length}项到角色库；项目来源更新未保存，原项目引用已保留，请重试保存项目。${result.error || ""}`);
      }
      else if (result.error) setVisualAssetError(`${result.savedNames.length ? `已保存${result.savedNames.length}项；` : ""}${result.error}`);
      else setNotice(`已保存${result.savedNames.length}项到我的视觉资产；项目引用由你另行选择应用`);
      return directorAssets ? result.assets.map(candidate => ({ ...originals.find(item => item.planId === candidate.planId)!, saved: candidate.saved })) : result.assets;
    } catch (error) {
      if (attemptedSourceUpdate && runRef.current.id === beforeSourceUpdate.id) {
        const restored = rollbackVisualAssetMode(runRef.current, beforeSourceUpdate, attemptedSourceUpdate);
        runRef.current = restored; setRun(restored);
      }
      setVisualAssetError(error instanceof Error ? error.message : "资产保存未确认，当前候选仍保留"); return [];
    }
    finally { visualAssetMutationRef.current = false; setVisualAssetSaving(false); }
  }, [rememberDirectorAssetExport, rememberVisualAssetCandidate, saveVisualAssetContext, token, referenceOnly]);

  const applyVisualAssets = useCallback(async (mutation: DrawerVisualAssetMutation, saveToLibrary: boolean, removeDraft = false): Promise<boolean> => {
    if (initialReferenceBlockedRef.current.has(imageDownloadOwnerRef.current + "\0" + runRef.current.id)) { setVisualAssetError("上次参考采用保存结果尚未确认，请刷新读取原项目核对后再修改引用。"); return false; }
    if (referenceOnly && !removeDraft) { setVisualAssetError("参考图库可制作和保存图片；请从分镜工作台选择需要使用的位置。"); return false; }
    if (!contextReadyRef.current || navigationRef.current) { setVisualAssetError("请先选择并加载项目，再选用参考图。"); return false; }
    if (visualAssetMutationRef.current || imageSubmissionsRef.current.size) { setVisualAssetError("请等待当前参考更新或生图提交完成"); return false; }
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    const before = runRef.current;
    const owner = imageDownloadOwnerRef.current;
    let attempted: WorkbenchRun | undefined;
    let rollbackBaseline = before;
    const savedNames: string[] = [];
    const assertEditable = (cards: WorkbenchCard[]) => {
      if (cards.some(card => imageAttemptNeedsResolution(card) || card.imageBillingState === "pending"
        || videoNeedsRequestReconciliation(card) || isActiveVideoStatus(card.videoStatus)
        || (card.videoStatus === "failed" && card.videoRetryable !== true)
        || (card.videoBillingState !== undefined && card.videoBillingState !== null
          && !(VIDEO_HISTORY_SETTLED_BILLING_STATES as readonly string[]).includes(card.videoBillingState))
        || videoSubmissionsRef.current.has(card.id) || boardExportLocksRef.current.has(card.id))) {
        throw new Error("对应段落仍有原请求或费用待确认，请先查询原任务；当前参考与全部结果保持不变。");
      }
    };
    const confirmMediaUpdate = (cards: WorkbenchCard[]) => {
      const count = cards.filter(card => card.imageUrl || card.imageRef || card.imageRecordId || card.videoUrl || card.videoTaskId).length;
      return !count || window.confirm(`此参考影响 ${count} 个已有媒体的段落。更换后保留旧分镜与视频，并标记需要更新；请手动重新生成分镜后再生成视频。本次仅更新引用，不生成、不扣费。`);
    };
    try {
      if (mutation.type === "remove" && (visualAssetGenerationRef.current
        || pendingAssetAttempts.some(attempt => attempt.planId === mutation.slotId)
        || referenceUploadPending.some(upload => upload.contextId === before.id && upload.draft.planId === mutation.slotId))) {
        throw new Error("这张参考仍有生成或上传结果待确认，请先查询原请求；本次未删除。");
      }
      const priorAffected = before.cards.filter(card => requestedVisualAssetIds(card, before.visualAssetPlan).includes(mutation.slotId));
      if (mutation.type === "remove") {
        assertEditable(priorAffected);
        if (!confirmMediaUpdate(priorAffected)) return false;
        attempted = { ...removeStoryboardReference(before, mutation.slotId, removeDraft), updatedAt: Date.now() };
        attempted.directorIntake = pruneStoryboardDirectorAssetConfirmations(attempted, mutation.slotId);
        runRef.current = attempted; setRun(attempted);
        if (!await saveVisualAssetContext(createStoryboardPersistenceSnapshot(attempted), true)) throw new Error("参考卡片删除保存未确认，卡片与引用仍保留，请重试。");
        if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== owner || runRef.current.id !== before.id) return false;
        if (removeDraft) setVisualAssetCandidates(items => items.filter(item => item.planId !== mutation.slotId || item.projectId && item.projectId !== before.id));
        setNotice(removeDraft ? "已删除这张参考卡及项目引用；图库图片、旧分镜和视频均保留。" : "已移除此项项目引用；图库图片、旧分镜和视频均保留。");
        return true;
      }
      let candidates = [{ ...mutation.asset, planId: mutation.slotId }];
      // A library label describes the source. The target slot owns the project's role and reference kinds.
      const slot = before.visualAssetPlan?.assets.find(asset => asset.id === mutation.slotId);
      if (slot) candidates[0].role = slot.role;
      const candidateToAsset = (candidate: DrawerVisualAsset) => storyboardCandidateToAsset(candidate, before.visualAssetPlan);
      let plan = mutateVisualAssetSlot(before.visualAssetPlan || { mode: "selected", assets: [] }, { type: "upsert", asset: candidateToAsset(candidates[0]) });
      const affected = affectedVisualAssetCards(before.cards, before.visualAssetPlan, plan);
      assertEditable(affected);
      if (!confirmMediaUpdate(affected)) return false;
      if (saveToLibrary) {
        const directorAssets = Boolean(before.directorIntake);
        const originals = directorAssets ? candidates.map(candidate => directorAssetExportCandidate(before, candidate)) : candidates;
        const result = await saveStoryboardVisualAssetCandidates({ selected: originals, projectId: before.id, token: token || "", exported: explicitlyExportedAssetsRef.current,
          onSaved: (candidate, original) => {
            if (directorAssets) rememberDirectorAssetExport({ ...originals.find(item => item.planId === original.planId && item.assetId === original.assetId)!, saved: true }, before.id);
            else rememberVisualAssetCandidate(candidate, before.id, original.assetId);
          } });
        savedNames.push(...result.savedNames);
        if (result.savedNames.length && !await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("资产库已保存，项目候选记录未保存确认；请保留本页后重试保存项目。");
        if (result.error) throw new Error(result.error);
        candidates = directorAssets ? result.assets.map(candidate => ({ ...originals.find(item => item.planId === candidate.planId)!, saved: candidate.saved })) : result.assets;
        if (!candidates[0]) throw new Error("参考候选未确认，未修改项目引用。");
        plan = mutateVisualAssetSlot(before.visualAssetPlan || { mode: "selected", assets: [] }, { type: "upsert", asset: candidateToAsset(candidates[0]) });
      }
      const adoptedSlotId = candidateToAsset(candidates[0]).id;
      const neededIds = new Set([adoptedSlotId, ...affected.flatMap(card => requestedVisualAssetIds(card, plan))]);
      const urls = await resolveVisualAssetUrls({ ...plan, assets: plan.assets.filter(asset => neededIds.has(asset.id)), defaultAssetIds: undefined });
      if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== owner) throw new Error("登录身份已改变，未在当前页面更新引用");
      const adoptedSource = plan.assets.find(asset => asset.id === adoptedSlotId)?.source;
      if (!adoptedSource || !urls.some(url => url.assetId === adoptedSource.assetId && url.previewUrl.trim())) throw new Error("参考图片归属或可读性未确认，未更新引用");
      if ((!saveToLibrary && runRef.current !== before) || runRef.current.id !== before.id) throw new Error("项目内容已变化，请重新确认引用");
      const latest = runRef.current;
      assertEditable(affectedVisualAssetCards(latest.cards, latest.visualAssetPlan, plan));
      rollbackBaseline = latest;
      const affectedIds = new Set(affected.map(card => card.id));
      const cards = latest.cards.map(card => affectedIds.has(card.id) ? markVisualAssetMediaStale(card,
        prepareSelectedCardSourceUpdate({ card, previousPlan: latest.visualAssetPlan, plan, urls, limit: referenceLimit }).card,
        latest.visualAssetPlan, plan) : card);
      attempted = { ...latest, updatedAt: Date.now(), visualAssetPlan: plan, cards };
      // Save the exact source and its confirmation together after the authenticated read.
      attempted.directorIntake = confirmStoryboardDirectorAsset(attempted, adoptedSlotId, new Date().toISOString());
      runRef.current = attempted; setRun(attempted);
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(attempted), true)) throw new Error("项目引用保存未确认，候选仍保留");
      submittedRunIdsRef.current.add(attempted.id);
      setNotice(`已确认${plan.assets.length}项项目参考；${cards.filter(card => card.visualAssetSelectionMode === "project").length}段使用项目默认，单独选择的分段保持各自引用${saveToLibrary ? "，新资产已保存到库" : ""}`);
      return true;
    } catch (error) {
      let rollbackNotice = "";
      if (attempted && scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === before.id) {
        const latest = runRef.current;
        const selectionRestored = rollbackSelectionTransaction(latest, rollbackBaseline, attempted);
        const confirmationRestored = selectionRestored !== latest && latest.directorIntake === attempted.directorIntake
          ? { ...selectionRestored, directorIntake: rollbackBaseline.directorIntake } : selectionRestored;
        const restored = removeDraft && confirmationRestored !== latest && latest.visualAssetWorkspace === attempted.visualAssetWorkspace
          ? { ...confirmationRestored, visualAssetWorkspace: rollbackBaseline.visualAssetWorkspace } : confirmationRestored;
        runRef.current = restored; setRun(restored);
        rollbackNotice = restored !== latest ? "；已恢复本次变更前的引用" : "；检测到后续编辑，当前页面保留最新内容，请核对并重新保存";
      }
      const message = visualAssetSelectionError(error, "参考应用失败") + rollbackNotice;
      setVisualAssetError(savedNames.length ? `${savedNames.join("、")}已保存到库；${message}` : message);
      return false;
    } finally { visualAssetMutationRef.current = false; setVisualAssetSaving(false); }
  }, [referenceLimit, rememberDirectorAssetExport, rememberVisualAssetCandidate, resolveVisualAssetUrls, saveStoryboardProject, saveVisualAssetContext, token, referenceOnly, pendingAssetAttempts, referenceUploadPending]);

  // User-initiated completion only: restoring history never silently selects a new source.
  // Generation/upload has already saved its receipt and released its own lock here.
  const withFirstReferenceAdoption = useCallback(async (
    input: DrawerVisualAssetInput, operation: () => Promise<DrawerVisualAsset | null>,
  ): Promise<DrawerVisualAsset | null> => {
    const original = runRef.current;
    const owner = imageDownloadOwnerRef.current;
    if (initialReferenceBlockedRef.current.has(owner + "\0" + original.id)) { setVisualAssetError("上次参考采用保存结果尚未确认，请刷新读取原项目核对后继续；已有图片保留。"); return null; }
    const draft = original.visualAssetWorkspace?.drafts.find(item => item.planId === input.planId);
    // Director turnarounds stay candidates until the user inspects and applies each image.
    const canAdopt = !original.directorIntake && !referenceOnly && Boolean(draft) && draft?.role === input.role
      && !original.visualAssetPlan?.assets.find(asset => asset.id === input.planId)?.source
      && (original.visualAssetPlan?.mode !== "off" || original.visualAssetPlan.assets.length === 0);
    const draftIdentity = JSON.stringify(draft);
    const planIdentity = JSON.stringify(original.visualAssetPlan);
    const result = await operation();
    if (!result || !canAdopt) return result;
    const intentCurrent = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && Boolean(userId && token) && imageDownloadOwnerRef.current === owner && owner === userId + "\0" + token
      && runRef.current.id === original.id && result.planId === input.planId && result.role === input.role
      && JSON.stringify(runRef.current.visualAssetPlan) === planIdentity
      && JSON.stringify(runRef.current.visualAssetWorkspace?.drafts.find(item => item.planId === input.planId)) === draftIdentity;
    if (!intentCurrent() || visualAssetMutationRef.current
      || initialReferenceBlockedRef.current.has(owner + "\0" + original.id)) return result;
    visualAssetMutationRef.current = true; initialReferenceAdoptionRef.current = true; setVisualAssetSaving(true);
    const before = runRef.current;
    let saveStarted = false;
    const assertCurrent = () => {
      if (!intentCurrent() || runRef.current !== before) throw new Error("身份、项目、参考或分镜已改变，自动关联未确认，图片候选已保留。");
    };
    try {
      const busy = Boolean(visualAssetGenerationRef.current || visualAssetBatchRef.current || referenceUploadOperationRef.current
        || referenceUploadPendingRef.current.length || readStoryboardAssetAttempts(window.localStorage, userId).some(item => (item.projectId || item.referenceSessionId) === before.id)
        || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size || boardExportLocksRef.current.size || batchAuthorizationRef.current);
      const adoption = await adoptFirstStoryboardReference({ document: before, candidate: result,
        asset: storyboardCandidateToAsset(result, before.visualAssetPlan), busy, limit: referenceLimit,
        assertCurrent, resolve: resolveVisualAssetUrls,
        save: async next => { saveStarted = true; return saveStoryboardProject(createStoryboardPersistenceSnapshot(next), true, true); },
        commit: next => { runRef.current = next; setRun(next); submittedRunIdsRef.current.add(next.id); },
      });
      if (adoption.status === "adopted") {
        setNotice(`“${result.name}”已自动采用并关联${adoption.affectedCount}个分段；每段可单独选择参考，生成分镜和视频由你点击执行。`);
      } else {
        setNotice("参考图已保存为候选；已有结果或参考操作需要先确认，可查看图片下方的采用状态。");
      }
    } catch (error) {
      // The original paid operation succeeded. Never retry it for an adoption/save failure.
      if (saveStarted) initialReferenceBlockedRef.current.add(owner + "\0" + original.id);
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === original.id) {
        const reason = error instanceof Error && !/^FIRST_REFERENCE_/u.test(error.message) ? error.message : "参考图片归属或自动关联保存尚未确认";
        setVisualAssetError(`图片已保存为候选；${reason}${saveStarted ? "。请刷新读取原项目核对后继续，勿重新生成图片。" : "。可明确点击使用这张后继续。"}`);
      }
    } finally { initialReferenceAdoptionRef.current = false; visualAssetMutationRef.current = false; if (scopeMountedRef.current) setVisualAssetSaving(false); }
    return result;
  }, [referenceOnly, referenceLimit, resolveVisualAssetUrls, saveStoryboardProject, token, userId]);

  const updateVisualAssetSelection = useCallback(async (assetIds: string[], cardId?: string, mode?: "project" | "custom") => {
    if (!contextReadyRef.current || navigationRef.current || visualAssetMutationRef.current || imageSubmissionsRef.current.size) return;
    const before = runRef.current;
    const plan = before.visualAssetPlan;
    if (plan?.mode !== "selected") return;
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    let attempted: WorkbenchRun | undefined;
    try {
      const target = cardId ? before.cards.find(card => card.id === cardId) : undefined;
      if (cardId && !target) throw new Error("原分段不存在，请重新选择");
      const requestedCard = target && mode === "project" ? { ...target, visualAssetSelectionMode: "project" as const } : undefined;
      const subset = requestedCard ? requestedVisualAssetPlan(requestedCard, plan) : { ...plan, assets: plan.assets.filter(asset => assetIds.includes(asset.id)), defaultAssetIds: undefined };
      const urls = await resolveVisualAssetUrls(subset);
      if (runRef.current !== before) throw new Error("项目内容已变化，请重新确认引用");
      if (target) {
        const changed = requestedCard
          ? rebindSelectedCard({ card: requestedCard, previousPlan: plan, plan, urls, limit: referenceLimit })
          : chooseCustomAssets({ card: target, plan, assetIds, urls, limit: referenceLimit });
        attempted = { ...before, updatedAt: Date.now(), cards: before.cards.map(card => card.id === target.id ? changed : card) };
      } else {
        const changed = changeProjectDefaults({ cards: before.cards, plan, defaultAssetIds: assetIds, urls, limit: referenceLimit });
        attempted = { ...before, updatedAt: Date.now(), cards: changed.cards, visualAssetPlan: changed.plan };
      }
      const changedReferences = attempted.cards.filter(card => visualAssetReferenceContentChanged(
        before.cards.find(item => item.id === card.id)!, card, before.visualAssetPlan, attempted!.visualAssetPlan!));
      if (changedReferences.some(card => imageAttemptNeedsResolution(card) || card.imageBillingState === "pending"
        || videoNeedsRequestReconciliation(card) || isActiveVideoStatus(card.videoStatus)
        || (card.videoStatus === "failed" && card.videoRetryable !== true)
        || (card.videoBillingState !== undefined && card.videoBillingState !== null
          && !(VIDEO_HISTORY_SETTLED_BILLING_STATES as readonly string[]).includes(card.videoBillingState))
        || videoSubmissionsRef.current.has(card.id) || boardExportLocksRef.current.has(card.id))) {
        attempted = undefined; throw new Error("原媒体任务或费用尚未确认，未更改参考选择。");
      }
      const changedMedia = changedReferences.filter(card => {
        const old = before.cards.find(item => item.id === card.id)!;
        return Boolean(old.imageUrl || old.imageRef || old.imageRecordId || old.videoUrl || old.videoTaskId);
      });
      if (changedMedia.length && !window.confirm(`参考选择将影响 ${changedMedia.length} 个已有媒体的段落。旧结果保留并标记需要更新；本次不生成、不扣费。`)) { attempted = undefined; return; }
      attempted = { ...attempted, cards: attempted.cards.map(card => markVisualAssetMediaStale(before.cards.find(item => item.id === card.id)!, card, before.visualAssetPlan, attempted!.visualAssetPlan!)) };
      runRef.current = attempted; setRun(attempted);
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(attempted), true)) throw new Error("参考选择保存未确认");
      setNotice(cardId ? "已保存本段参考选择" : "已保存项目默认，跟随项目的分段已更新");
    } catch (error) {
      let rollbackNotice = "";
      if (attempted) {
        const latest = runRef.current;
        const restored = rollbackSelectionTransaction(latest, before, attempted);
        runRef.current = restored; setRun(restored);
        rollbackNotice = restored !== latest ? "；已恢复本次变更前的选择" : "；检测到后续编辑，当前页面保留最新内容，请核对并重新保存";
      }
      setVisualAssetError(visualAssetSelectionError(error, "参考选择未确认") + rollbackNotice);
    } finally { visualAssetMutationRef.current = false; setVisualAssetSaving(false); }
  }, [referenceLimit, resolveVisualAssetUrls, saveStoryboardProject]);

  const addCard = useCallback(async (slot?: { count: 1 | 2; field: "image" | "video" }) => {
    if (!contextReadyRef.current || navigationRef.current) return;
    if (visualAssetMutationRef.current) return;
    const current = runRef.current;
    const count = slot?.count ?? 1;
    if (current.cards.length + count > MAX_CARDS) return;
    visualAssetMutationRef.current = true;
    setVisualAssetSaving(true);
    try {
      // Blank slots are presentation only until chosen. Resolve shared references once.
      const newCards = Array.from({ length: count }, (_, i) => createCard(current.cards.length + i + 1));
      const urls = await resolveVisualAssetUrls(requestedVisualAssetPlan(newCards[0], current.visualAssetPlan));
      if (runRef.current !== current) { setNotice("当前项目内容已变化，请重新添加分段"); return; }
      const additions = newCards.map(card => rebindSelectedCard({ card, plan: current.visualAssetPlan, urls, limit: referenceLimit }));
      const next = { ...current, updatedAt: Date.now(), cards: [...current.cards, ...additions] };
      runRef.current = next;
      setRun(next);
      const lastId = additions[additions.length - 1].id;
      if (compactEditor) setAddedCardId(lastId);
      if (slot) requestAnimationFrame(() => {
        const target = document.getElementById("sbw-card-" + lastId);
        target?.querySelector<HTMLTextAreaElement>(".sbw-" + slot.field + "-flow .sbw-flow-prompt textarea")?.focus();
      });
      setVisualAssetError("");
    } catch (error) { setVisualAssetError(visualAssetSelectionError(error, "参考图未就绪，未添加分段")); } finally { visualAssetMutationRef.current = false; setVisualAssetSaving(false); }
  }, [compactEditor, referenceLimit, resolveVisualAssetUrls]);

  const copyCompletedImageToNewCard = useCallback((cardId: string) => {
    if (!contextReadyRef.current || navigationRef.current || visualAssetMutationRef.current || batchMode) return;
    setRun(current => {
      const original = current.cards.find(card => card.id === cardId);
      if (!original || !isUnavailableCompletedStoryboardImage(original) || current.cards.length >= MAX_CARDS) return current;
      const copied = { ...createCard(current.cards.length + 1),
        imagePrompt: original.imagePrompt, imageExactText: original.imageExactText,
        imageTextLayoutEnabled: original.imageTextLayoutEnabled, imageAnnotationIssue: original.imageAnnotationIssue, videoPrompt: original.videoPrompt, videoInputs: normalizeStoryboardVideoInputs(original.videoInputs),
        narration: original.narration, referenceImageUrls: [...original.referenceImageUrls],
        visualAssetRefs: original.visualAssetRefs?.map(ref => ({ ...ref })),
        visualAssetRefsMode: original.visualAssetRefsMode, visualAssetSelectionMode: original.visualAssetSelectionMode };
      const next = { ...current, updatedAt: Date.now(), cards: [...current.cards, copied] };
      runRef.current = next;
      return next;
    });
    setNotice("已复制提示词与参考到新分镜，原卡和费用收据保留；请在新卡确认报价后手动提交，本次未生成或扣费。");
  }, [batchMode]);

  const retryCompletedImageRead = useCallback((card: WorkbenchCard) => {
    if (card.imageMediaState !== "unavailable" || !isUnavailableCompletedStoryboardImage(card) || !card.imageRef) return;
    patchCard(card.id, { imageMediaState: undefined, imageRetryBlocked: false, imageError: undefined,
      imageUrl: generatedImagePreviewUrl(card.imageRef), imageValidatedAt: undefined }, undefined,
    current => current.cards.some(item => item.id === card.id && item.imageRecordId === card.imageRecordId && item.imageMediaState === "unavailable"));
  }, [patchCard]);

  const removeCard = useCallback((cardId: string) => {
    if (imageSubmissionsRef.current.has(cardId) || videoSubmissionsRef.current.has(cardId)) return;
    setRun((current) => {
      const target = current.cards.find((card) => card.id === cardId);
      if (!target || imageSubmissionsRef.current.has(cardId) || videoSubmissionsRef.current.has(cardId) || imageAttemptNeedsResolution(target) || isActiveVideoStatus(target.videoStatus) || current.cards.length === 1) return current;
      const next = {
        ...current,
        updatedAt: Date.now(),
        cards: current.cards.filter((card) => card.id !== cardId).map((card, index) => ({ ...card, order: index + 1 })),
      };
      runRef.current = next;
      return next;
    });
  }, []);

  const copyText = useCallback(async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label}已复制`);
    } catch {
      setNotice("浏览器未允许复制，请展开分段，选中文字后手动复制。");
    }
  }, []);

  const pastePrompt = useCallback(async (cardId: string, field: "imagePrompt" | "videoPrompt", label: string) => {
    const owner = imageDownloadOwnerRef.current;
    const projectId = runRef.current.id;
    const canPaste = () => {
      const card = runRef.current.cards.find(item => item.id === cardId);
      return scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
        && imageDownloadOwnerRef.current === owner && runRef.current.id === projectId && !!card
        && !imageSubmissionsRef.current.has(cardId) && !videoSubmissionsRef.current.has(cardId)
        && !imageAttemptNeedsResolution(card) && !isActiveVideoStatus(card.videoStatus) && !batchAuthorizationRef.current;
    };
    if (!canPaste()) { setNotice("当前分段任务正在处理，请等待完成后修改提示词。"); return; }
    if (!navigator.clipboard?.readText) {
      setNotice("当前浏览器不支持直接读取剪贴板，请在输入框中使用 Ctrl+V");
      return;
    }
    try {
      const value = await navigator.clipboard.readText();
      if (!canPaste()) { setNotice("任务或项目已改变，未粘贴提示词。"); return; }
      if (!value.trim()) {
        setNotice("剪贴板中没有可粘贴的文字");
        return;
      }
      patchCard(cardId, { [field]: value } as Pick<WorkbenchCard, typeof field>);
      setNotice(`${label}已从剪贴板粘贴`);
    } catch {
      setNotice("浏览器未允许读取剪贴板，请在输入框中使用 Ctrl+V");
    }
  }, [patchCard]);

  const applyImportedSegments = useCallback(async (input: {
    highEnergyDirector?: true;
    projectId?: string;
    agentModels?: { image?: ImageModel; video?: VideoModel };
    executionMode?: StoryboardExecutionMode;
    segments: Array<StoryboardAgentOutputSegment & { visualAssetRefs?: StoryboardVisualAssetRef[]; directorExecution?: StoryboardDirectorExecution }>;
    visualAssetPlan?: StoryboardVisualAssetPlan;
    directorIntake?: StoryboardDirectorIntakeState;
    draftImportNotice?: string;
    wardrobePlan?: StoryboardWardrobePlan;
    environmentGroups?: WorkbenchRun["environmentGroups"];
    title: string;
    ratio?: WorkbenchRatio | null;
    videoDuration?: 8 | 10 | 15;
    successNotice: string;
  }): Promise<string | null> => {
    // Other projects retain their own recoverable receipts. Reopening a previously imported target still protects it.
    const pendingHere = allAssetAttempts.some(item => {
      const source = item.projectId || item.referenceSessionId;
      return !source || source === runRef.current.id || source === input.projectId;
    });
    if (visualAssetMutationRef.current || visualAssetGenerationRef.current || referenceUploadOperationRef.current || pendingHere) {
      setNotice("参考资产正在处理或结果待核验，请先确认原请求后再导入新项目");
      return null;
    }
    if (runRef.current.cards.some((card) => imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus))) {
      setNotice("当前有任务正在生成、自动保存或待核验，请等待系统处理完成");
      return null;
    }
    if (!input.segments.length || input.segments.length > MAX_CARDS) {
      setNotice(`一次只能导入 1 至 ${MAX_CARDS} 段分镜`);
      return null;
    }

    const current = runRef.current;
    const importGeneration = workspaceGenerationRef.current;
    visualAssetMutationRef.current = true;
    setVisualAssetSaving(true);
    try {
      const now = Date.now();
      const { image, video } = input.agentModels || {};
      const base = input.agentModels ? {
        ...createRun(0),
        imageModelId: image?.id || "",
        videoModelId: video?.id || "",
        imageResolution: effectiveImageResolution(image, current.imageResolution),
        videoResolution: effectiveVideoResolution(video, current.videoResolution),
      } : current;
      const importLimit = input.agentModels
        ? Math.min(MAX_REFERENCES, image ? getImageModelCapabilities(image).maxReferenceImages : MAX_REFERENCES)
        : referenceLimit;
      const hasProposedPlan = input.visualAssetPlan !== undefined;
      const importedMode = input.executionMode === "reference" || (!input.executionMode && input.visualAssetPlan?.mode === "selected")
        ? "reference" : "ordinary";
      const proposedPlan = input.visualAssetPlan ? { ...input.visualAssetPlan, mode: importedMode === "reference" ? "selected" as const : "off" as const } : undefined;
      const proposedUrls = await resolveVisualAssetUrls(proposedPlan);
      const proposedPlanResolved = Boolean(proposedPlan?.mode === "selected" && proposedPlan.assets.every((asset) =>
        proposedUrls.some((item) => item.assetId === asset.source?.assetId)));
      const activeVisualAssetPlan = hasProposedPlan
        ? proposedPlan
        : importedMode === "reference" && base.visualAssetPlan?.mode === "selected" ? base.visualAssetPlan : undefined;
      const importedVisualAssetWorkspace = createImportedStoryboardVisualAssetWorkspace(activeVisualAssetPlan);
      if (input.directorIntake && activeVisualAssetPlan?.mode === "selected") {
        // An assets-only package owns explicit drafts even when a legacy generation policy is absent.
        importedVisualAssetWorkspace.drafts = activeVisualAssetPlan.assets
          .filter(asset => (asset.role === "character" || asset.role === "pet") && !asset.source)
          .map(asset => ({ planId: asset.id, role: asset.role, name: asset.name,
            prompt: asset.referencePrompts.find(reference => reference.kind === "turnaround")!.prompt,
            tagsText: (asset.tags || []).join("，"), customCategory: asset.customCategory || "" }));
      }
      // Keep every URL that did resolve. A failed, unrelated environment asset
      // must not block a segment that explicitly requests another scene.
      const inheritedUrls = hasProposedPlan ? proposedUrls : await resolveVisualAssetUrls(activeVisualAssetPlan);
      if (importGeneration !== workspaceGenerationRef.current || runRef.current !== current) return null;
      const segmentBindingFailures: string[] = [];
      const bindImportedSegment = (segment: StoryboardAgentOutputSegment & { visualAssetRefs?: StoryboardVisualAssetRef[] }) => {
        const refsSpecified = segment.visualAssetRefs !== undefined;
        const scopedCard = { ...createCard(1), sceneId: segment.sceneId, sceneZone: segment.sceneZone, visualAssetRefsMode: refsSpecified ? "explicit" as const : "legacy" as const, visualAssetSelectionMode: refsSpecified ? "custom" as const : segment.sceneId ? undefined : "project" as const, visualAssetRefs: segment.visualAssetRefs || [] };
        const requestedIds = requestedVisualAssetIds(scopedCard, activeVisualAssetPlan);
        const binding = bindVisualAssetPlan(scopedCard, activeVisualAssetPlan, inheritedUrls, importLimit, requestedIds);
        if (proposedPlanResolved && activeVisualAssetPlan?.mode === "selected" && (binding.missing.length || binding.overLimit.length)) {
          segmentBindingFailures.push(`分段${segment.sourceNumber || ""}:${[...binding.missing, ...binding.overLimit].join(",")}`);
        }
        return binding;
      };
      const legacyBinding = bindImportedSegment(input.segments[0]);
      if (segmentBindingFailures.length) throw new Error(`部分分段环境资产未能按段绑定：${segmentBindingFailures.join("；")}`);
      archiveRunSnapshot("批量建卡前");
      const next: WorkbenchRun = {
        ...base,
        id: input.projectId || createId("storyboard-run"),
        executionMode: importedMode,
        smartContinuity: false,
        chainRevision: 1,
        createdAt: now,
        updatedAt: now,
        ratio: input.ratio && isWorkbenchRatio(input.ratio) ? input.ratio : current.ratio,
        // Three equal views need a landscape sheet; the original video ratio stays in the intake.
        ...(input.directorIntake?.phase === "assets" ? { imageRatio: "16:9" as const }
          : input.ratio && isWorkbenchRatio(input.ratio) ? { imageRatio: input.ratio } : {}),
        videoDuration: input.videoDuration || current.videoDuration,
        videoDurationMode: "auto",
        title: input.title,
        directorIntake: input.directorIntake,
        highEnergyDirector: input.highEnergyDirector,
        draftImportNotice: input.draftImportNotice,
        wardrobePlan: input.wardrobePlan || base.wardrobePlan,
        environmentGroups: input.environmentGroups || base.environmentGroups || [],
        visualAssetPlan: { ...activeVisualAssetPlan, mode: importedMode === "reference" ? "selected" : "off", assets: activeVisualAssetPlan?.assets || [] },
        visualAssetWorkspace: importedVisualAssetWorkspace,
        cards: input.segments.map((segment, index) => {
          const binding = index === 0 ? legacyBinding : bindImportedSegment(segment);
          return {
          ...binding.card,
          ...createCard(index + 1),
          label: `分段 ${index + 1}`,
          sourceNumber: segment.sourceNumber,
          narration: segment.narration,
          imagePrompt: segment.imagePrompt,
          videoPrompt: segment.videoPrompt,
          directorExecution: segment.directorExecution,
          sceneId: segment.sceneId,
          sceneZone: segment.sceneZone,
          styleLock: segment.styleLock,
          sceneLock: segment.sceneLock,
          camera: segment.camera,
          dynamicState: segment.dynamicState || [],
          capabilityGaps: segment.capabilityGaps || [],
           bottomPanelRole: segment.bottomPanelRole,
           qualityChecks: segment.qualityChecks,
           wardrobeChangeEvents: segment.wardrobeChangeEvents,
          visualAssetRefsMode: segment.visualAssetRefs !== undefined ? "explicit" : "legacy",
          visualAssetSelectionMode: segment.visualAssetRefs !== undefined ? "custom" : segment.sceneId ? undefined : "project",
          referenceImageUrls: [...binding.card.referenceImageUrls],
          // An unresolved new plan stays pending; it never inherits old images.
          visualAssetRefs: (() => {
            const expected = segment.visualAssetRefs !== undefined
              ? segment.visualAssetRefs.filter((ref) => !activeVisualAssetPlan || activeVisualAssetPlan.assets.some((asset) => asset.id === ref.assetId))
              : (activeVisualAssetPlan?.mode === "selected"
                ? requestedVisualAssetIds({ ...createCard(1), visualAssetSelectionMode: segment.sceneId ? undefined : "project", sceneId: segment.sceneId, sceneZone: segment.sceneZone, visualAssetRefsMode: "legacy" }, activeVisualAssetPlan)
                    .flatMap((assetId) => {
                      const asset = activeVisualAssetPlan.assets.find((item) => item.id === assetId);
                      return asset ? [{ assetId: asset.id, role: asset.role, referenceKinds: [visualAssetReferenceKind(asset.role, asset.cameraCoverage)], sceneId: asset.sceneId, sceneZone: asset.sceneZone, cameraCoverage: asset.cameraCoverage }] : [];
                    }) : []);
            const boundIds = new Set(binding.card.visualAssetRefs.map((ref) => ref.assetId));
            return [...binding.card.visualAssetRefs, ...expected.filter((ref) => !boundIds.has(ref.assetId))];
          })(),
          };
        }),
      };
      if (segmentBindingFailures.length) throw new Error(`部分分段环境资产未能按段绑定：${segmentBindingFailures.join("；")}`);
      runRef.current = next;
      setRun(next);
      const pendingAssetNotice = proposedPlan?.mode === "selected" && !proposedPlanResolved
        ? `；Agent 提出了 ${proposedPlan.assets.length} 个视觉资产计划，但尚未与“我的视觉资产”中的真实图片匹配，请确认资产后再生成`
        : "";
      const bindingWarning = segmentBindingFailures.length
        ? `部分分段环境资产未能按段绑定：${segmentBindingFailures.join("；")}`
        : "";
      setNotice(`${input.successNotice}${pendingAssetNotice}${bindingWarning ? `；${bindingWarning}` : ""}`);
      return next.id;
    } finally {
      if (importGeneration === workspaceGenerationRef.current) { visualAssetMutationRef.current = false; setVisualAssetSaving(false); }
    }
  }, [archiveRunSnapshot, allAssetAttempts, referenceLimit, resolveVisualAssetUrls]);

  const confirmGeneralScriptHandoff = useCallback(async () => {
    if (generalScriptHandoff.status !== "ready") return;
    const workspaceGeneration = workspaceGenerationRef.current;
    const { handoff } = generalScriptHandoff;
    const plan = handoff.bridge.workbenchImport;
    const importedDurations = new Set(
      plan.segments.map((segment) => segment.targetDurationSeconds).filter((duration): duration is 8 | 10 | 15 => Boolean(duration)),
    );
    if (importedDurations.size > 1) {
      setNotice("通用短剧包含多个视频时长，当前工作台不能把不同段落安全合并到一个运行；请按时长分批导入");
      return;
    }
    const importedRunId = await applyImportedSegments({
      segments: plan.segments,
      title: plan.title,
      ratio: plan.workbenchRatio,
      videoDuration: [...importedDurations][0],
      successNotice: `已导入 ${plan.segments.length} 个生产段：生图 Prompt 和视频 Prompt 已建卡；没有调用模型或扣费`,
    });
    if (!importedRunId || workspaceGeneration !== workspaceGenerationRef.current) return;

    setGeneralScriptImportedRunId(importedRunId);
    setGeneralScriptHandoff({ status: "imported", handoff });
  }, [applyImportedSegments, generalScriptHandoff]);

  const confirmAgentHandoff = useCallback(async () => {
    if (agentHandoff.status !== "ready" || agentImportBusyRef.current || !token || !userId || !contextReadyRef.current) return;
    agentImportBusyRef.current = true;
    const { handoff, plan } = agentHandoff;
    const ownerAtStart = userId + "\0" + token;
    const workspaceGeneration = workspaceGenerationRef.current;
    const isCurrentImport = () => scopeMountedRef.current && imageDownloadOwnerRef.current === ownerAtStart
      && workspaceGeneration === workspaceGenerationRef.current;
    try {
    const projectId = await storyboardAgentImportProjectId(userId, handoff.handoff_id, handoff.payload);
    if (!isCurrentImport()) return;
    if (runRef.current.id === projectId) {
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("同一交接的项目保存未确认，当前草稿保留；请核对原项目，不会另建副本。");
      if (!isCurrentImport()) return;
      acknowledgeAgentWorkbenchHandoffAcrossTabs("storyboard-workbench", userId, handoff.handoff_id);
      setAgentHandoff({ status: "imported", handoff, plan });
      router.replace(`/storyboard-workbench?projectId=${encodeURIComponent(projectId)}`, { scroll: false });
      return;
    }
    const lookup = await fetch(`/api/storyboard/projects?id=${encodeURIComponent(projectId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!isCurrentImport()) return;
    if (lookup.ok) {
      const existing = normalizeRun(await cloud.restore(projectId));
      if (!existing || existing.id !== projectId) throw new Error("同一交接已有项目，但当前读取未确认；未新建或覆盖草稿。");
      if (!isCurrentImport()) return;
      runRef.current = existing; setRun(existing); setConfirmedProjectSnapshot(existing.id + ":" + JSON.stringify(createStoryboardPersistenceSnapshot(existing)));
      acknowledgeAgentWorkbenchHandoffAcrossTabs("storyboard-workbench", userId, handoff.handoff_id);
      setAgentHandoff({ status: "imported", handoff, plan });
      setNotice("已打开这次交接的原项目；已有编辑、参考和媒体保持不变，未重复创建。");
      router.replace(`/storyboard-workbench?projectId=${encodeURIComponent(projectId)}`, { scroll: false });
      return;
    }
    const lookupBody = await lookup.json().catch(() => ({})) as { code?: string };
    if (!isCurrentImport()) return;
    if (lookup.status !== 404 || lookupBody.code !== "PROJECT_NOT_FOUND") throw new Error("交接项目状态暂不可确认，本次未新建项目；请稍后重新读取。");
    const agentModels = matchStoryboardImport(plan, runRef.current, imageModelsRef.current, videoModelsRef.current);
    const matched = [
      agentModels.image && agentModels.image.id !== runRef.current.imageModelId ? "生图" : "",
      agentModels.video && agentModels.video.id !== runRef.current.videoModelId ? "视频" : "",
    ].filter(Boolean).join("和");
    const importedRunId = await applyImportedSegments({
      projectId,
      agentModels,
      highEnergyDirector: plan.promptDraft && plan.intakeVerified && plan.settings.directorMode === "high_energy" ? true : undefined,
      executionMode: plan.executionMode,
      segments: plan.phase === "assets" ? [{ sourceNumber: 1, narration: plan.sourceScript, imagePrompt: "", videoPrompt: "" }] : plan.segments.map((segment) => {
        const prepared = prepareStoryboardVoiceover(segment.narration, segment.videoPrompt, plan.commitKey.startsWith("agent-prompt-draft:"));
        return {
          sourceNumber: segment.sourceIndex,
          ...prepared,
          imagePrompt: segment.imagePrompt,
          directorExecution: plan.promptDraft || plan.phase === "draft" ? undefined : buildStoryboardDirectorExecution(plan, { ...segment, ...prepared }),
          visualAssetRefs: segment.visualAssetRefs,
          sceneId: segment.sceneId,
          sceneZone: segment.sceneZone,
          styleLock: segment.styleLock,
          sceneLock: segment.sceneLock,
          camera: segment.camera,
          dynamicState: segment.dynamicState,
          capabilityGaps: segment.capabilityGaps,
          bottomPanelRole: segment.bottomPanelRole,
          qualityChecks: segment.qualityChecks,
          wardrobeChangeEvents: segment.wardrobeChangeEvents,
        };
      }),
      wardrobePlan: plan.wardrobePlan,
      draftImportNotice: plan.phase === "draft" && !plan.promptDraft ? `${plan.legacyDraftWarning || "历史提示词草稿，请核对原备注与分段"}\n原特殊备注：${plan.originalInput.special_notes || "无"}` : undefined,
      directorIntake: plan.phase === "assets" || plan.phase === "planned" ? { phase: plan.phase, input: plan.originalInput, sourceMessageId: plan.messageId } : undefined,
      visualAssetPlan: plan.visualAssetPlan,
      environmentGroups: plan.environmentGroups,
      title: plan.phase === "assets" ? "角色三视图 · 分镜前置" : plan.promptDraft && !plan.intakeVerified ? `提示词草稿（待核对）· ${plan.segments.length} 段` : `Agent 分镜 · ${plan.segments.length} 个生产段`,
      ratio: plan.settings.aspectRatio,
      videoDuration: plan.settings.targetDurationSeconds,
      successNotice: [
        plan.phase === "assets" ? "角色参考已导入，请先生成或上传参考图" : `已导入 ${plan.segments.length} 段分镜`,
        matched && `已按分镜设置匹配${matched}模型，请核对左侧价格`,
        !agentModels.video && "未找到与接收卡型号和时长兼容的模型，请手动选择视频模型",
        ...(plan.importWarnings || []),
        "未生成、未扣费",
      ].filter(Boolean).join("。"),
    });
    if (!importedRunId) return;
    if (!isCurrentImport() || runRef.current.id !== projectId) return;
    if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("分镜已完整建卡，但项目保存尚未确认；当前草稿保留，不会另建副本或生成媒体。");
    if (!isCurrentImport()) return;
    acknowledgeAgentWorkbenchHandoffAcrossTabs("storyboard-workbench", userId, handoff.handoff_id);
    setAgentHandoff({ status: "imported", handoff, plan });
    router.replace(`/storyboard-workbench?projectId=${encodeURIComponent(projectId)}`, { scroll: false });
    } catch (error) { if (isCurrentImport()) setNotice(error instanceof Error ? error.message : "交接保存未确认，当前内容保留。"); }
    finally { if (isCurrentImport()) agentImportBusyRef.current = false; }
  }, [agentHandoff, applyImportedSegments, cloud.restore, router, saveStoryboardProject, token, userId]);

  const copyDirectorResume = useCallback(async () => {
    const current = runRef.current;
    const owner = imageDownloadOwnerRef.current;
    try {
      const text = buildStoryboardDirectorResumeCard(current);
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(current), true)) throw new Error("资产项目尚未保存确认，请稍后再复制续写卡。");
      if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== owner || runRef.current !== current) throw new Error("资产或项目已改变，请重新确认后复制。");
      await navigator.clipboard.writeText(text);
      setNotice("续写卡已复制。粘贴到原智能体对话继续；系统会核验已采用的人物、宠物三视图，再输出分镜提示词。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "复制未完成，请重试复制；已有图片会保留。");
    }
  }, [saveStoryboardProject]);

  const restoreDirectorOriginalAssets = useCallback(async () => {
    if (!contextReadyRef.current || navigationRef.current || !token || visualAssetMutationRef.current || visualAssetGenerationRef.current) return false;
    const before = runRef.current;
    const slotIds = directorLegacyAssetSlotIds(before);
    if (!slotIds.length) return false;
    const owner = imageDownloadOwnerRef.current;
    const assertCurrent = () => {
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || imageDownloadOwnerRef.current !== owner || runRef.current !== before) {
        throw new Error("项目或登录身份已变化，原图未应用；请重新读取原项目。");
      }
    };
    visualAssetMutationRef.current = true; setVisualAssetSaving(true); setVisualAssetError("");
    try {
      const recovered: DrawerVisualAsset[] = [];
      for (const slotId of slotIds) {
        assertCurrent();
        const response = await fetch(`/api/storyboard/director-assets/original?projectId=${encodeURIComponent(before.id)}&assetId=${encodeURIComponent(slotId)}`,
          { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        const data = await response.json() as { candidate?: DrawerVisualAsset; error?: string };
        if (!response.ok || !data.candidate?.previewUrl?.trim()) throw new Error(data.error || "原生成图暂不可读取，旧项目与图库副本仍保留。");
        const candidate = normalizeStoryboardVisualAssetWorkspace({ drafts: [], candidates: [data.candidate] })!.candidates[0];
        const asset = before.visualAssetPlan?.assets.find(item => item.id === slotId);
        if (!asset || candidate.planId !== slotId || candidate.projectId !== before.id || candidate.role !== asset.role
          || candidate.assetId !== `generated_${candidate.historyRecordId}` || candidate.storageKey !== undefined || !candidate.prompt?.trim()) {
          throw new Error("原生成图回执不完整，旧项目保持不变。");
        }
        recovered.push({ ...candidate, previewUrl: data.candidate.previewUrl });
      }
      assertCurrent();
      const restoredIds = new Set(recovered.map(candidate => candidate.planId));
      const workspace = before.visualAssetWorkspace || { drafts: [], candidates: [] };
      const next: WorkbenchRun = { ...before, updatedAt: Date.now(), visualAssetWorkspace: normalizeStoryboardVisualAssetWorkspace({ ...workspace,
        candidates: [...recovered, ...workspace.candidates.filter(candidate => !restoredIds.has(candidate.planId))],
      }), directorIntake: before.directorIntake ? { ...before.directorIntake,
        confirmedAssets: (before.directorIntake.confirmedAssets || []).filter(confirmation => !restoredIds.has(confirmation.planId)),
      } : undefined };
      if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(next), true)) throw new Error("原生成图已找回，但项目保存未确认；旧状态保留，请重试恢复，不会重新生成。");
      assertCurrent();
      runRef.current = next; setRun(next);
      setVisualAssetCandidates(items => [...recovered, ...items.filter(candidate => candidate.projectId !== before.id || !restoredIds.has(candidate.planId))]);
      setVisualAssetRecoveryRevision(revision => revision + 1);
      setNotice("已恢复原生成图，请查看人物和宠物图片后分别点击“使用这张”。本次仅找回原图，未生成新图、未重新确认采用。");
      return true;
    } catch (error) {
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === before.id) {
        setVisualAssetError(error instanceof Error ? error.message : "原生成图恢复未确认，旧项目与图库副本仍保留。");
      }
      return false;
    } finally { visualAssetMutationRef.current = false; if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner) setVisualAssetSaving(false); }
  }, [saveStoryboardProject, token]);

  useEffect(() => {
    if (!autoHandoff || freshWorkspace || importReleased || manualImportOnly.current
      || !storageReady || !cloudReady || projectContext !== "ready" || agentHandoff.status !== "ready"
      || imageModelCatalogState === "loading" || videoModelCatalogState === "loading"
      || new URLSearchParams(window.location.search).get("autoImport") !== "1") return;
    if (automaticAgentImportRef.current === agentHandoff.handoff.handoff_id) return;
    automaticAgentImportRef.current = agentHandoff.handoff.handoff_id;
    void confirmAgentHandoff().finally(() => { if (scopeMountedRef.current) setImportReleased(true); });
  }, [agentHandoff, autoHandoff, freshWorkspace, importReleased, cloudReady, confirmAgentHandoff, imageModelCatalogState, videoModelCatalogState, projectContext, storageReady]);

  const uploadReferences = useCallback(async (card: WorkbenchCard, files: FileList | null) => {
    if (!files?.length || !token) return;
    if (!referenceLimit) return setNotice("当前图片模型不支持参考图，请切换模型后再上传");
    const replaceExisting = card.referenceImageUrls.length >= referenceLimit;
    const slots = replaceExisting ? referenceLimit : Math.max(0, referenceLimit - card.referenceImageUrls.length);
    setUploadingCardId(card.id);
    try {
      const urls: string[] = [];
      for (const file of Array.from(files).slice(0, slots)) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("category", "image");
        formData.append("source", "storyboard-workbench");
        const response = await fetch("/api/storage/upload", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData });
        const data = await response.json().catch(() => ({})) as { file?: { url?: string; key?: string }; error?: string };
        if (!response.ok) throw new Error(data.error || `${file.name}上传失败`);
        // 私有存储不返回公开 url：用 storageKey 换取当前用户可读的地址，避免线上“上传失败”
        const owned = data.file?.url ? { url: data.file.url } : data.file?.key ? await readOwnedStoryboardImage({ storageKey: data.file.key }) : null;
        if (!owned?.url) throw new Error(data.error || `${file.name}上传结果未能读取，请到我的图片核对`);
        urls.push(owned.url);
      }
      patchCard(card.id, { referenceImageUrls: (replaceExisting ? urls : [...card.referenceImageUrls, ...urls]).slice(0, referenceLimit),
        ...(replaceExisting ? { visualAssetRefs: [] } : {}) });
      setNotice(`分段${card.order}已${replaceExisting ? "替换" : "加入"}${urls.length}张参考图`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "参考图上传失败");
    } finally {
      setUploadingCardId("");
    }
  }, [patchCard, readOwnedStoryboardImage, referenceLimit, token]);

  const ensureInitialReferencesAdopted = useCallback(async (): Promise<boolean> => {
    const before = runRef.current;
    const owner = imageDownloadOwnerRef.current;
    // An unconfirmed project write survives a mode change. Only a re-read can resolve it.
    if (initialReferenceBlockedRef.current.has(owner + "\0" + before.id)) { setNotice("上次参考采用保存结果尚未确认，请刷新页面重新读取原项目核对后继续；本次未提交生图"); return false; }
    if (resolveStoryboardExecutionMode(before) !== "reference") return true;
    if (before.directorIntake?.phase === "planned") {
      try { collectStoryboardDirectorReferenceBindings(before, before.directorIntake.input, "workbench"); return true; }
      catch (error) { setNotice(error instanceof Error ? error.message : "请先逐项确认角色参考图。"); return false; }
    }
    const confirmNewIdentityAdopted = () => {
      const current = runRef.current;
      const choices = visibleReferenceChoicesRef.current;
      if ((current.visualAssetPlan?.mode !== "selected" && referenceDisplayMode !== "reference") || choices?.projectId !== current.id
        || choices.owner !== imageDownloadOwnerRef.current) return true;
      const pending = current.visualAssetWorkspace?.candidates.find(candidate => candidate.projectId === current.id
        && (candidate.role === "character" || candidate.role === "pet")
        && choices.ids[candidate.planId] === candidate.assetId
        && !current.visualAssetPlan?.assets.find(asset => asset.id === candidate.planId)?.source?.assetId);
      if (!pending) return true;
      setNotice(`上方“${pending.name}”仍是未采用候选，请先点击“使用这张”；若不需要此角色，可删除该参考卡或切换普通模式。本次未提交分镜生成。`);
      return false;
    };
    const missing = before.visualAssetPlan?.mode === "selected" && before.visualAssetPlan.generationPolicy?.initialRequiredAssetIds.some(id => !before.visualAssetPlan!.assets.find(asset => asset.id === id)?.source);
    if (!missing) return confirmNewIdentityAdopted();
    if (initialReferenceAdoptionRef.current || visualAssetMutationRef.current) { setNotice("参考采用正在保存，请等待确认；本次未提交生图"); return false; }
    const choices = visibleReferenceChoicesRef.current;
    const ids = { ...(choices?.ids || {}) };
    const assertCurrent = () => {
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || !token || !userId
        || imageDownloadOwnerRef.current !== owner || owner !== userId + "\0" + token || runRef.current !== before
        || choices?.owner !== owner || choices.projectId !== before.id
        || visibleReferenceChoicesRef.current?.owner !== owner || visibleReferenceChoicesRef.current.projectId !== before.id
        || JSON.stringify(visibleReferenceChoicesRef.current.ids) !== JSON.stringify(ids)) throw new Error("身份、项目或可见参考已改变，本次未提交生图");
    };
    initialReferenceAdoptionRef.current = true;
    visualAssetMutationRef.current = true; setVisualAssetSaving(true);
    let saveStarted = false;
    try {
      const busy = Boolean(visualAssetGenerationRef.current || visualAssetBatchRef.current || referenceUploadOperationRef.current
        || referenceUploadPendingRef.current.length || readStoryboardAssetAttempts(window.localStorage, userId).some(item => (item.projectId || item.referenceSessionId) === before.id)
        || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size || boardExportLocksRef.current.size || batchAuthorizationRef.current);
      await adoptInitialStoryboardReferences({ document: before, visibleIds: ids, busy, limit: referenceLimit,
        assertCurrent, resolve: resolveVisualAssetUrls,
        save: async next => { saveStarted = true; return saveStoryboardProject(createStoryboardPersistenceSnapshot(next), true, true); },
        commit: next => { runRef.current = next; setRun(next); },
      });
      return confirmNewIdentityAdopted();
    } catch (error) {
      if (saveStarted) initialReferenceBlockedRef.current.add(owner + "\0" + before.id);
      if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === before.id) setNotice(error instanceof Error ? error.message : "参考采用尚未确认，本次未提交生图");
      return false;
    } finally { initialReferenceAdoptionRef.current = false; visualAssetMutationRef.current = false; if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner) setVisualAssetSaving(false); }
  }, [referenceDisplayMode, referenceLimit, resolveVisualAssetUrls, saveStoryboardProject, token, userId]);

  const generateImage = useCallback(async (cardId: string, batchAuthorization?: StoryboardBatchAuthorization) => {
    const invocationRunId = runRef.current.id;
    const invocationOwner = userId + "\0" + token;
    if (resolveStoryboardExecutionMode(runRef.current) !== "chained" && runRef.current.directorIntake?.phase === "assets") { setNotice("请先生成计划中已声明角色的三视图并确认采用，再复制续写卡回原智能体生成分镜提示词。"); return null; }
    if (resolveStoryboardExecutionMode(runRef.current) === "reference" && runRef.current.directorIntake?.phase === "planned") {
      try { collectStoryboardDirectorReferenceBindings(runRef.current, runRef.current.directorIntake.input, "workbench"); }
      catch (error) { setNotice(error instanceof Error ? error.message : "请先逐项确认角色参考图。"); return null; }
    }
    // A click that silently returns reads as a broken button; tell the user why.
    if (!contextReadyRef.current) { setNotice("页面数据尚未就绪，请稍候再试或刷新页面"); return null; }
    if (navigationRef.current || view !== "workbench") return null;
    if (!scopeMountedRef.current) { setNotice("页面正在切换，请稍后再试"); return null; }
    let assertPlannedDirectorReferencesCurrent: () => void;
    try { assertPlannedDirectorReferencesCurrent = resolveStoryboardExecutionMode(runRef.current) !== "reference" ? () => undefined : await verifyPlannedDirectorReferences(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "角色原生成回执核验失败，本次未提交。"); return null; }
    if (!scopeMountedRef.current) { setNotice("页面正在切换，请稍后再试"); return null; }
    if (imageDownloadOwnerRef.current !== invocationOwner || runRef.current.id !== invocationRunId) { setNotice("当前账号或项目已变化，请刷新页面后重试"); return null; }
    if (visualAssetMutationRef.current) { setNotice("参考资产正在保存，请确认完成后再生成分镜图"); return null; }
    let current = runRef.current;
    const imageSubmissionOwner = imageDownloadOwnerRef.current;
    let card = current.cards.find((item) => item.id === cardId);
    if (card?.removedFromEditor && !card.imageRecoveryReady) return null;
    if (resolveStoryboardExecutionMode(current) === "chained" && chainBusyRef.current && !batchAuthorization && !card?.imageRecoveryReady) { setNotice("串联正在等待当前原任务，请暂停后再单独生成。"); return null; }
    if (boardExportLocksRef.current.has(cardId)) { setNotice("本段正在导出分镜板，请稍后再试"); return null; }
    if (imageSubmissionsRef.current.has(cardId)) {
      setNotice(`分段${card?.order || ""}的生图请求已经提交，请勿重复点击`);
      return null;
    }
    if (!token) { setNotice("请先登录后再生成"); return null; }
    if (!card) { setNotice("分镜卡片不存在，请刷新后重试"); return null; }
    if (card.imageReferenceState !== "stale" && isOwnedStoryboardBoard(card) && (!hasValidatedImage(card) || card.imageRecoveryReady)) { setNotice(`正在恢复分段${card.order}的已有分镜图，请稍候`); await restoreOwnedBoard(cardId, card.imageRecordId); return null; }
    try { assertBatchAuthorization(current, card, "images", batchAuthorizationRef.current, batchAuthorization); }
    catch (error) { setNotice(error instanceof Error ? error.message : "批量参数已改变，本段未提交"); return null; }
    if (card.imageRetryBlocked) {
      setNotice(isCompletedInlineImageReceipt(card)
        ? `分段${card.order}的图片已完成，临时图片不可恢复，已禁止重复提交`
        : pendingShotImageNotice(card.order, true));
      return null;
    }
    if (isActiveVideoStatus(card.videoStatus)) {
      setNotice(`分段${card.order}的视频仍在生成，请先终止视频任务再重新生图`);
      return null;
    }
    // Narration belongs to post-production. It does not limit a still image.
    if (!batchAuthorization && !imageAttemptNeedsResolution(card)) {
      if (!await ensureInitialReferencesAdopted()) return null;
      if (!scopeMountedRef.current || imageDownloadOwnerRef.current !== invocationOwner || runRef.current.id !== invocationRunId
        || imageSubmissionsRef.current.has(cardId) || visualAssetMutationRef.current || navigationRef.current) return null;
      current = runRef.current; card = current.cards.find(item => item.id === cardId);
      if (!card) return null;
    }
    imageSubmissionsRef.current.add(cardId);
    const imageOperation = Symbol(cardId);
    imageSubmissionOperationsRef.current.set(cardId, imageOperation);
    let clientIdempotencyKey = "";
    let clientTraceId = "";
    let requestSnapshot: StoryboardImageRequestSnapshot | null = null;
    let preparedImageBatchInput: string | undefined;
    let completedInlineReceipt: Partial<WorkbenchCard> | null = null;
    let imageProviderDispatched = false;
    let releaseImageDispatch: (() => void) | undefined;
    let rollbackImageSubmission: () => void = () => undefined;
    let expectedImageInput = storyboardImageSubmissionInput(current, card);
    const sameImageSubmissionScope = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageDownloadOwnerRef.current === imageSubmissionOwner && runRef.current.id === current.id;
    const sameImageRequestCurrent = () => {
      const latest = runRef.current.cards.find(item => item.id === cardId);
      return sameImageSubmissionScope() && imageSubmissionOperationsRef.current.get(cardId) === imageOperation && imageSubmissionsRef.current.has(cardId)
        && Boolean(clientIdempotencyKey && latest?.imageClientRequestId === clientIdempotencyKey);
    };
    const assertImageSubmissionCurrent = () => {
      const latest = runRef.current.cards.find(item => item.id === cardId);
      if (!sameImageSubmissionScope() || imageSubmissionOperationsRef.current.get(cardId) !== imageOperation || !latest || (latest.removedFromEditor && !latest.imageRecoveryReady) || !imageSubmissionsRef.current.has(cardId)
        || storyboardImageSubmissionInput(runRef.current, latest) !== expectedImageInput) {
        throw Object.assign(new Error("项目、账号、提示词或参考输入已改变，本次未提交生图"),
          { requestAccepted: false, confirmedRejected: true, upstreamCalled: false, billed: false });
      }
    };
    try {
      const recovering = card.imageRecoveryReady === true;
      const checkingUnclaimed = !recovering && card.imageStatus === "failed" && card.imageWaitStopped === true
        && !card.imageRetryBlocked && card.imageBillingState === "not_charged" && !!card.imageClientRequestId;
      if (!recovering && typeof navigator !== "undefined" && navigator.locks) {
        releaseImageDispatch = await acquireStoryboardDispatch("image", userId, current.id, cardId, navigator.locks);
        assertImageSubmissionCurrent();
      }
      if (checkingUnclaimed) {
        const receipt = await inspectStoryboardImageAttempt(card).catch(() => null);
        assertImageSubmissionCurrent();
        if (receipt?.state !== "not_found") {
          patchCard(cardId, { imageStatus: "failed", imageWaitStopped: !receipt,
            imageRetryBlocked: true, imageBillingState: "pending", imageError: "原单状态已变化或暂时无法读取，请查原单。" });
          setImageCheckEpoch(n => n + 1);
          setNotice("分段 " + card.order + " 需重新核对原单，本次未提交。");
          return null;
        }
      }
      let modelName = "";
      let imageClientRequestFingerprint = "";
      // Resolve a fresh URL for URL-only channels. The request snapshot stores the source IDs only.
      let previousImage: string | undefined;
      if (recovering) {
        if (!card.imageClientRequestId) {
          patchCard(cardId, {
            imageStatus: "failed",
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageError: "原生图请求号缺失，已保留任务并禁止重放。",
          });
          setNotice(`分段${card.order}缺少原请求号，无法安全续接`);
          return null;
        }
        clientIdempotencyKey = card.imageClientRequestId;
        clientTraceId = deriveStoryboardImageTraceId(card);
        const confirmed = await inspectStoryboardImageAttempt(card).catch(() => null);
        if (!sameImageRequestCurrent()) return null;
        if (confirmed?.state === "completed" && confirmed.deliveryMode === "inline_ephemeral") {
          if (await restoreOwnedBoard(cardId, confirmed.recordId)) return null;
          if (!sameImageRequestCurrent()) return null;
          const latest = runRef.current.cards.find(item => item.id === cardId);
          const keepMedia = Boolean(latest && latest.imageRecordId === confirmed.recordId && latest.imageDeliveryMode === "inline_ephemeral" && latest.imageUrl?.startsWith("blob:") && ephemeralImageUrlsRef.current.has(latest.imageUrl) && latest.imageValidatedAt);
          patchCard(cardId, { ...storyboardInlineReceiptFields(confirmed), imageStatus: "done", imageUrl: keepMedia ? latest?.imageUrl : undefined, imageValidatedAt: keepMedia ? latest?.imageValidatedAt : undefined, imageRef: undefined, imageRecordId: confirmed.recordId, imageDeliveryMode: "inline_ephemeral", imageRecoveryReady: false, imageRetryBlocked: !keepMedia, imageError: keepMedia ? undefined : "临时图片仅原页面可用，费用收据已保留；本次未重新生成" });
          return null;
        }
        if (confirmed?.state === "completed" && confirmed.deliveryMode === "provider_url" && confirmed.recordId) {
          const ref = GeneratedImageReferenceSchema.parse({ schema: "generated_image_ref.v1", recordId: confirmed.recordId });
          const preview = generatedImagePreviewUrl(ref);
          const decoded = await browserImageReady(preview);
          if (!sameImageRequestCurrent()) return null;
          patchCard(cardId, { ...storyboardGeneratedReceiptFields(confirmed), imageStatus: "done", imageRef: ref, imageRecordId: ref.recordId, imageDeliveryMode: "provider_url", imageUrl: preview, imageWidth: decoded.width, imageHeight: decoded.height, imageValidatedAt: Date.now(), imageRecoveryReady: false, imageRetryBlocked: false, imageError: undefined });
          return { cardId, imageUrl: preview };
        }
        if (confirmed?.state === "completed" && confirmed.assetId) {
          try {
            const restored = await readOwnedStoryboardImage(
              { assetId: confirmed.assetId },
              card.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(current),
            );
            if (!sameImageRequestCurrent()) return null;
            patchCard(cardId, {
              imageStatus: "done",
              imageUrl: restored.url,
              imageAssetId: restored.assetId,
              imageRecordId: confirmed.recordId, imageRef: undefined, imageDeliveryMode: undefined,
              imageStorageKey: restored.storageKey,
              imageWidth: restored.width,
              imageHeight: restored.height,
              imageValidatedAt: Date.now(),
              imageRecoveryReady: false,
              imageRetryBlocked: false,
              imageError: undefined,
            });
            setNotice(`分段${card.order}图片已自动显示，没有再次调用生成模型`);
            return { cardId, imageUrl: restored.url };
          } catch (error) {
            if (!sameImageRequestCurrent()) return null;
            patchCard(cardId, {
              imageStatus: "running",
              imageValidatedAt: undefined,
              imageRecoveryReady: true,
              imageRetryBlocked: false,
              imageError: `${error instanceof Error ? error.message : "已完成图片暂时无法读取"}；系统正在重新获取展示地址。`,
            });
            setNotice(`分段${card.order}图片已生成，系统正在重新获取展示地址，不会再次调用模型`);
            return null;
          }
        }
        if (confirmed?.canRecover !== true) {
          patchCard(cardId, {
            imageStatus: confirmed?.state === "processing" ? "running" : "failed",
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageError: confirmed?.message || "原结果状态暂未确认，系统已保留任务并禁止重复生成。",
          });
          setNotice(`分段${card.order}的原结果尚未确认，未提交任何生成`);
          return null;
        }
        if (!isStoryboardImageRequestSnapshot(card.imageRequestSnapshot) || !card.imageClientRequestFingerprint) {
          patchCard(cardId, {
            imageStatus: "failed",
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageError: "原生图请求参数不完整，已保留任务并禁止重放。",
          });
          setNotice(`分段${card.order}缺少原请求参数，无法安全续接`);
          return null;
        }
        requestSnapshot = card.imageRequestSnapshot;
        imageClientRequestFingerprint = await buildClientRequestFingerprint(storyboardImageFingerprintPayload(requestSnapshot));
        if (!sameImageRequestCurrent()) return null;
        if (imageClientRequestFingerprint !== card.imageClientRequestFingerprint) {
          patchCard(cardId, {
            imageStatus: "failed",
            imageRecoveryReady: false,
            imageRetryBlocked: true,
            imageError: "原生图请求快照校验失败，已禁止重放。",
          });
          setNotice(`分段${card.order}的原请求快照校验失败，未提交任何生成`);
          return null;
        }
        modelName = card.imageModelNameUsed || "原生图模型";
      } else {
        if (!card.imagePrompt.trim()) { setNotice("请先粘贴分镜生图 Prompt"); return null; }
        const model = imageModels.find((item) => item.id === current.imageModelId);
        if (!model) { setNotice("图片模型尚未加载"); return null; }
        const selectionIssue = storyboardImageModelSelectionIssue(model);
        if (selectionIssue) { setNotice(publicModelSelectionNotice(selectionIssue, "生图模型")); return null; }
        if (!supportedImageRatios(model).includes(effectiveImageRatio(current))) { setNotice("当前图片模型不支持所选图片比例，请重新选择图片比例。"); return null; }
        const capabilities = getImageModelCapabilities(model);
        if (resolveStoryboardExecutionMode(current) === "chained") {
          const ordered = [...current.cards].sort((a,b) => a.order-b.order), position = ordered.findIndex(item => item.id === cardId);
          if (position > 0) {
            await chainSaveAndReadback(ordered[0].id);
            if (position > 1) await chainSaveAndReadback(ordered[position-1].id);
            assertImageSubmissionCurrent(); current = runRef.current;
          }
        }
        if (resolveStoryboardExecutionMode(current) === "chained" && storyboardChainManualReferences(card).length) throw new Error("此段保留了手动参考图，请先移除手动参考图再使用串联；原参考图未更改，本次未提交。");
        const chainContext = resolveStoryboardExecutionMode(current) === "chained" ? storyboardChainContext(current, cardId, capabilities.maxReferenceImages) : undefined;
        const refreshed = chainContext ? { ...card, referenceImageUrls: [] as string[], visualAssetRefs: [] } : await refreshStoryboardVisualAssetReferences({ card, plan: current.visualAssetPlan, limit: capabilities.maxReferenceImages, resolve: resolveVisualAssetUrls });
        const beforeReferenceCommit = runRef.current;
        const liveCard = beforeReferenceCommit.cards.find(item => item.id === cardId);
        assertImageSubmissionCurrent();
        if (!liveCard) throw new Error("分镜卡片已删除，本次未提交");
        assertBatchSnapshotCurrent(runRef.current, cardId, "images", batchAuthorization);
        preparedImageBatchInput = batchCardInput(chainContext ? card : refreshed, "images");
        if (!chainContext && refreshed !== card) {
          // Commit this verified resolver refresh before async hashing and snapshot checks.
          // A scheduled React updater cannot be the authority for the next request step.
          const next = { ...beforeReferenceCommit, updatedAt: Date.now(), cards: beforeReferenceCommit.cards.map(item => item.id === cardId
            ? { ...item, referenceImageUrls: refreshed.referenceImageUrls, visualAssetRefs: refreshed.visualAssetRefs } : item) };
          runRef.current = next; setRun(next);
        }
        expectedImageInput = storyboardImageSubmissionInput(runRef.current, runRef.current.cards.find(item => item.id === cardId)!);
        if (refreshed.referenceImageUrls.length > Math.min(MAX_REFERENCES, capabilities.maxReferenceImages)) {
          setNotice(capabilities.supportsReferenceInput
            ? `当前分镜最多接收${Math.min(MAX_REFERENCES, capabilities.maxReferenceImages)}张参考图，请移除多余图片或切换模型`
            : "当前图片模型不支持参考图，请移除参考图或切换模型");
          return null;
        }
        modelName = storyboardImageModelName(model);
        const link = planShot(current, cardId, Math.min(MAX_REFERENCES, capabilities.maxReferenceImages), refreshed.referenceImageUrls.length);
        if (link.blocked) throw new Error(link.reason);
        const source: ShotSource = {};
        if (link.previousId) {
          const parent = current.cards.find(item => item.id === link.previousId);
          if (!parent || !hasValidatedImage(parent) || !parent.imageRecordId || parent.imageRetryBlocked || parent.imageRecoveryReady)
            throw new Error("请先完成并核对上一段分镜图，或将本段设为独立构图。");
          source.continuityCardId = parent.id;
          source.continuityRecordId = parent.imageRecordId;
          if (!sourceStillCurrent(current, cardId, source)) throw new Error("上一段参考已更新，请先重绘上一段。");
          if (parent.imageAssetId && parent.imageStorageKey) {
            previousImage = (await readOwnedStoryboardImage({ assetId: parent.imageAssetId, storageKey: parent.imageStorageKey })).url;
          } else {
            const recordId = parent.imageRecordId;
            const originalUrl = parent.imageUrl!;
            const stillCurrent = () => {
              try { assertImageSubmissionCurrent(); } catch { return false; }
              return sourceStillCurrent(runRef.current, cardId, source);
            };
            if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true) || !stillCurrent())
              throw new Error("上一段原图尚未确认，本段未提交。");
            const owned = await saveStoryboardBoardOriginal({
              userId, token, runId: current.id, cardId: parent.id, recordId, url: originalUrl,
              width: parent.imageWidth || 0, height: parent.imageHeight || 0,
              cache: boardExportCacheRef.current, stillCurrent,
              readOriginal: async url => {
                if (url.startsWith("blob:")) return readStoryboardBoardBlob(originalBoardBlobsRef.current, url,
                  { owner: imageSubmissionOwner, runId: current.id, cardId: parent.id, recordId });
                const ref = GeneratedImageReferenceSchema.parse({ schema: "generated_image_ref.v1", recordId });
                const res = await fetch(generatedImagePreviewUrl(ref), { headers: { Authorization: `Bearer ${token}` },
                  cache: "no-store", signal: AbortSignal.timeout(30_000) });
                if (!res.ok) throw new Error("上一段原图不可读取，请恢复原图或改为独立构图。");
                const file = await res.blob();
                if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("上一段原图大小不支持参考，请改为独立构图。");
                return { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type.split(";", 1)[0] };
              },
              readOwned: ref => readOwnedStoryboardImage(ref, parent.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(current)),
            });
            previousImage = owned.url;
          }
          assertImageSubmissionCurrent();
          if (!sourceStillCurrent(runRef.current, cardId, source)) throw new Error("上一段已变化，本段未提交。");
          if (!previousImage || !/^https?:\/\//iu.test(previousImage)) throw new Error("原图链接不可用，本段未提交。");
          if (refreshed.referenceImageUrls.includes(previousImage)) throw new Error("上一段已在本段参考中，请改为独立构图以免重复引用。");
        }
        const referenceCount = chainContext ? storyboardChainReferences(chainContext).length : refreshed.referenceImageUrls.length + Number(Boolean(previousImage));
        if (current.directorIntake && current.visualAssetPlan?.mode === "selected" && !chainContext) {
          const castIssue = storyboardCastIssue(refreshed.visualAssetRefs, capabilities.maxCharacterReferences);
          if (castIssue) throw new Error(castIssue);
        }
        const minimum = Math.max(model.requiresImage ? 1 : 0, model.minReferenceImages || 0);
        if (referenceCount < minimum) throw new Error(`当前生图模型至少需要 ${minimum} 张参考图，请补齐或更换模型。`);
        const quote = storyboardImagePrice(model, effectiveImageResolution(model, current.imageResolution), referenceCount);
        if (!Number.isFinite(quote) || quote < 0) throw new Error("生图报价尚未确认，本次未提交");
        if (batchAuthorization && quote !== Number((batchAuthorization.price + referenceCount * batchAuthorization.referenceUnitPrice).toFixed(8))) throw new Error("批量生图报价已改变，本段未提交");
        if (!batchAuthorization && (card.imageUrl || card.videoUrl) &&
          !window.confirm(`重新生成分段${card.order}的分镜图？\n${modelName} · ${effectiveImageResolution(model, current.imageResolution)} · 本次报价 ¥${quote}\n旧版将先保存到历史。只想看原图请取消。`)) return null;
        requestSnapshot = {
          runId: current.id,
          cardId: card.id,
          cardOrder: card.order,
          prompt: card.imagePrompt,
          modelId: model.id,
          aspectRatio: effectiveImageRatio(current),
          resolution: effectiveImageResolution(model, current.imageResolution),
          ...(chainContext ? { chainContext } : {}),
          ...source,
          referenceImageUrls: [...refreshed.referenceImageUrls],
          presetReferences: activeStoryboardVisualAssetRefs(refreshed, current.visualAssetPlan).flatMap(ref => {
            const source = current.visualAssetPlan?.assets.find(asset => asset.id === ref.assetId)?.source;
            if (source?.kind !== "platform-preset") return [];
            const referenceIndex = refreshed.referenceImageUrls.indexOf(ref.boundReferenceUrl || ref.ownedReferenceUrl || "");
            if (!source.presetId || !source.presetRevision || referenceIndex < 0) throw new Error("预设身份或参考图片未落实，请重新选择，本次未提交");
            return [{ presetId: source.presetId, revision: source.presetRevision, referenceIndex }];
          }),
          visualAssetRefs: activeStoryboardVisualAssetRefs(refreshed, current.visualAssetPlan).slice(0, 16),
          strictSingleSubmit: true,
          // Preserve the original idempotency key for an unchanged, unclaimed request.
          attemptOrdinal: Math.max(1, Number(card.imageAttemptOrdinal || 0) + (checkingUnclaimed ? 0 : 1)),
        };
        imageClientRequestFingerprint = await buildClientRequestFingerprint(storyboardImageFingerprintPayload(requestSnapshot));
        const imageClientAttemptScope = `storyboard-image:${requestSnapshot.runId}:${requestSnapshot.cardId}`;
        const exactDigest = requestSnapshot.strictSingleSubmit
          ? await stableImageRequestDigest({
              ...storyboardImageFingerprintPayload(requestSnapshot),
              cardOrder: requestSnapshot.cardOrder,
            })
          : "";
        assertBatchSnapshotCurrent(runRef.current, cardId, "images", batchAuthorization, chainContext ? batchCardInput(card, "images") : batchCardInput(refreshed, "images"));
        const imageClientAttempt = requestSnapshot.strictSingleSubmit ? null : resolveBrowserClientAttempt({
          storageKey: imageClientAttemptScope,
          fingerprint: imageClientRequestFingerprint,
          prefix: "sbw-image",
          previousRequestId: card.imageClientRequestId,
          previousFingerprint: card.imageClientRequestFingerprint,
          previousTerminal: card.imageStatus === "done",
        });
        clientTraceId = requestSnapshot.strictSingleSubmit ? `imgtrace_${exactDigest}` : imageClientAttempt!.clientRequestId;
        clientIdempotencyKey = requestSnapshot.strictSingleSubmit ? `imgkey_${exactDigest}` : imageClientAttempt!.clientRequestId;
        if (card.imageUrl || card.videoUrl) {
          if (await archiveRunSnapshot(`分段${card.order}重新生图前`) === false) {
            setNotice("旧版分镜未能存入历史，本次未提交。请先保存项目。");
            return null;
          }
          assertImageSubmissionCurrent();
        }
      }

      // Recover the original delivery without restarting the wait or moving
      // this project above a more recent submission. Old times may be unknown.
      const updatedAt = Date.now();
      const submittedAt = recovering ? card.imageSubmittedAt : updatedAt;
      const lastSubmittedAt = recovering ? runRef.current.lastSubmittedAt : updatedAt;
      const imageSubmissionPatch: Partial<WorkbenchCard> = {
        continuousImageInputFingerprint: recovering ? card.continuousImageInputFingerprint : storyboardProductionImageFingerprint(current, { ...card, referenceImageUrls: requestSnapshot.referenceImageUrls, visualAssetRefs: requestSnapshot.visualAssetRefs }, requestSnapshot),
        continuousVideoInputFingerprint: undefined,
        imageStatus: "running",
        imageWaitStopped: recovering ? card.imageWaitStopped : undefined,
        imageReferenceState: recovering ? card.imageReferenceState : undefined,
        imageUrl: undefined,
        imageAssetId: undefined,
        imageStorageKey: undefined,
        imageRef: undefined,
        imageRecordId: undefined,
        imageDeliveryMode: undefined,
        imageMediaState: undefined,
        imageDeliveryExpectedPixelSize: undefined,
        imageOutputPolicyVersion: undefined,
        imageWidth: undefined,
        imageHeight: undefined,
        videoSourceImageUrl: undefined,
        imageValidatedAt: undefined,
        imageError: undefined,
        imageSubmittedAt: submittedAt,
        imageModelIdUsed: requestSnapshot.modelId,
        imageModelNameUsed: modelName,
        imageClientRequestId: clientIdempotencyKey,
        imageClientTraceId: clientTraceId,
        imageClientRequestFingerprint,
        imageRequestSnapshot: requestSnapshot,
        imageAttemptOrdinal: requestSnapshot.attemptOrdinal ?? card.imageAttemptOrdinal,
        imageQuotedPrice: storyboardImagePrice(
          imageModels.find((item) => item.id === requestSnapshot!.modelId),
          requestSnapshot.resolution,
          requestSnapshot.chainContext ? storyboardChainReferences(requestSnapshot.chainContext).length : requestSnapshot.referenceImageUrls.length + Number(Boolean(requestSnapshot.continuityCardId)),
        ),
        imagePriceCharged: undefined,
        imageBillingState: "pending",
        imageRecoveryReady: recovering,
        imageRetryBlocked: false,
        videoStatus: "idle",
        videoUrl: undefined,
        videoError: undefined,
        videoTaskId: undefined,
        videoTaskModelId: undefined,
        videoContentUrl: undefined,
        videoProgress: undefined,
        videoStartedAt: undefined,
        videoLastCheckedAt: undefined,
        videoStatusDetail: recovering ? "正在自动完成原故事板结果，不会重新生成" : "故事板已重新生成，原视频结果已失效",
          videoPollFailures: 0,
          videoMonitoringPaused: undefined,
          videoLifecycle: undefined,
        videoLifecycleError: undefined,
        videoRetryable: undefined,
        videoBillingState: undefined,
        videoPriceCharged: undefined,
      };
      assertImageSubmissionCurrent();
      const beforeSave = runRef.current;
      const beforeCard = beforeSave.cards.find(item => item.id === cardId)!;
      const submissionRun: WorkbenchRun = {
        ...beforeSave,
        lastSubmittedAt,
        updatedAt,
        cards: beforeSave.cards.map((item) => item.id === cardId ? { ...item, ...imageSubmissionPatch } : item),
      };
      rollbackImageSubmission = () => {
        if (!sameImageSubmissionScope()) return;
        const latest = runRef.current;
        const target = latest.cards.find(item => item.id === cardId);
        if (!target || target.imageClientRequestId !== clientIdempotencyKey || target.imageSubmittedAt !== submittedAt) return;
        const restored = { ...target } as unknown as Record<string, unknown>;
        const previous = beforeCard as unknown as Record<string, unknown>;
        for (const [field, written] of Object.entries(imageSubmissionPatch)) {
          if (!Object.is(restored[field], written)) continue;
          if (previous[field] === undefined) delete restored[field]; else restored[field] = previous[field];
        }
        const otherSubmission = latest.cards.some(item => item.id !== cardId
          && ((item.imageSubmittedAt || 0) >= updatedAt || (item.videoStartedAt || 0) >= updatedAt));
        const next = { ...latest, updatedAt: Date.now(),
          ...(!recovering && latest.lastSubmittedAt === submittedAt && !otherSubmission ? { lastSubmittedAt: beforeSave.lastSubmittedAt } : {}),
          cards: latest.cards.map(item => item.id === cardId ? restored as unknown as WorkbenchCard : item) };
        runRef.current = next; setRun(next);
      };
      runRef.current = submissionRun;
      setRun(submissionRun);
      const projectSaved = await saveStoryboardProject(createStoryboardPersistenceSnapshot(submissionRun), true);
      if (!sameImageRequestCurrent()) return null;
      if (!projectSaved) {
        // The project is the durable carrier for the prompt, model binding and
        // exact request keys. Never dispatch a paid provider call when that
        // carrier was not saved: closing this page would otherwise leave an
        // orphaned attempt that no storyboard can safely reconcile.
        rollbackImageSubmission();
        if (!recovering && !requestSnapshot.strictSingleSubmit) {
          clearBrowserClientAttempt(
            `storyboard-image:${requestSnapshot.runId}:${requestSnapshot.cardId}`,
            clientIdempotencyKey,
          );
        }
        setNotice(`任务${card.order}保存失败，本次未提交生图，请稍后重试`);
        return null;
      }
      submittedRunIdsRef.current.add(submissionRun.id);
      if (!recovering) assertBatchSnapshotCurrent(runRef.current, cardId, "images", batchAuthorization, preparedImageBatchInput);
      setNotice(recovering
        ? `任务${card.order}已保存，正在自动完成原故事板结果，不会创建新任务`
        : `任务${card.order}已保存，正在使用 ${modelName} ${card.imageUrl ? "重新生成" : "生成"}故事板`);

      // One explicit user action performs one POST; recoveries keep the original snapshot/key.
      {
        if (!scopeMountedRef.current) return null;
        let pendingInlineBlobUrl: string | undefined;
        let pendingInlineBlob: Blob | undefined;
        let pendingInlineRevoke: (() => void) | undefined;
        try {
          try { assertPlannedDirectorReferencesCurrent(); }
          catch (error) {
            if (recovering) throw error;
            throw Object.assign(error instanceof Error ? error : new Error("角色确认已改变，本次未提交。"),
              { requestAccepted: false, confirmedRejected: true, upstreamCalled: false, billed: false });
          }
          assertImageSubmissionCurrent();
          const dispatchCard = runRef.current.cards.find(item => item.id === cardId)!;
          if (dispatchCard.imageClientRequestId !== clientIdempotencyKey
            || dispatchCard.imageClientRequestFingerprint !== imageClientRequestFingerprint
            || dispatchCard.imageRequestSnapshot !== requestSnapshot) throw new Error("原生图请求身份已改变，本次未提交");
          if (!recovering && !sourceStillCurrent(runRef.current, cardId, requestSnapshot))
            throw Object.assign(new Error("上一段已变化，本段未提交。"), { confirmedRejected: true, requestAccepted: false, upstreamCalled: false, billed: false });
          imageProviderDispatched = true;
          const response = await fetch("/api/image/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE },
            signal: AbortSignal.timeout(320_000),
            body: JSON.stringify({
              prompt: continuityPrompt(requestSnapshot),
              mode: "local",
              modelId: requestSnapshot.modelId,
              style: "",
              aspectRatio: requestSnapshot.aspectRatio,
              resolution: requestSnapshot.resolution,
              ...(recovering && requestSnapshot.exactText ? { coverText: requestSnapshot.exactText } : {}),
              referenceImageUrls: previousImage ? [...requestSnapshot.referenceImageUrls, previousImage] : requestSnapshot.referenceImageUrls,
              ...(requestSnapshot.chainContext ? { chainContext: requestSnapshot.chainContext } : {}),
              ...(requestSnapshot.presetReferences?.length ? { presetReferences: requestSnapshot.presetReferences } : {}),
              referenceUsage: !requestSnapshot.continuityCardId && requestSnapshot.visualAssetRefs?.some((ref) => ref.role === "character" || ref.role === "pet")
                ? "character-identity"
                : "general",
              clientTraceId,
              clientIdempotencyKey,
              noRetry: requestSnapshot.strictSingleSubmit,
              strictSingleSubmit: requestSnapshot.strictSingleSubmit,
              resumeDeliveryOnly: recovering,
              clientNodeId: `${requestSnapshot.runId}-shot-${requestSnapshot.cardOrder}`,
              clientNodeTitle: `分镜工作台分段${requestSnapshot.cardOrder}`,
              historySurface: "storyboard-workbench",
            }),
          });
          const data = await response.json().catch(() => ({})) as {
            images?: Array<{ url?: string; recordId?: string; storageKey?: string; assetId?: string; width?: number; height?: number; deliveryMode?: string }>;
            recordId?: string;
            deliveryMode?: "provider_url" | "inline_ephemeral";
            error?: string;
            code?: string;
            state?: string;
            canResubmit?: boolean;
            sameKeyCanResubmit?: boolean;
            upstreamCalled?: boolean;
            billed?: boolean;
            requestAccepted?: boolean;
            cashCharged?: number;
            idempotencyReplayed?: boolean;
          };
          if (!sameImageRequestCurrent()) return null;
          if (response.ok) completedInlineReceipt = storyboardInlineReceiptFields(data);
          if (completedInlineReceipt) patchCard(cardId, completedInlineReceipt);
          let generatedUrl = data.images?.[0]?.url;
          if (response.ok && data.deliveryMode === "inline_ephemeral" && !generatedUrl) {
            patchCard(cardId, { ...completedInlineReceipt, imageStatus: "done", imageUrl: undefined, imageRecordId: data.recordId, imageDeliveryMode: "inline_ephemeral", imageRef: undefined, imageValidatedAt: undefined, imageRecoveryReady: false, imageRetryBlocked: true, imageError: "图片已成功生成且费用收据已保留；临时图片仅原页面可用，无法恢复" });
            return null;
          }
          if (data.images?.[0]?.deliveryMode === "inline_ephemeral" && generatedUrl) {
            const delivery = await resolveGeneratedImageClientDelivery(data);
            generatedUrl = delivery.url;
            pendingInlineRevoke = delivery.revoke;
            pendingInlineBlob = delivery.blob;
            pendingInlineBlobUrl = generatedUrl;
            if (!sameImageRequestCurrent()) return null;
          }
          if (!response.ok || !generatedUrl) {
            if (data.code === "MEDIA_STORAGE_PAUSED" && data.requestAccepted === false
              && data.upstreamCalled === false && data.billed === false && !recovering) {
              const reason = data.error || "存储服务暂停，本次未提交、未扣费。";
              if (batchAuthorization) batchAuthorization.storagePause = reason;
              clearBrowserClientAttempt(`storyboard-image:${current.id}:${card.id}`, clientIdempotencyKey);
              rollbackImageSubmission();
              setNotice(`分段${card.order}：${reason}`);
              return null;
            }
            const requestError = new Error(data.error || "图片模型没有返回故事板") as Error & {
              confirmedRejected?: boolean;
              upstreamCalled?: boolean;
              billed?: boolean;
              code?: string;
              requestAccepted?: boolean;
            };
            requestError.confirmedRejected = data.state === "rejected"
              && data.canResubmit === true
              && data.sameKeyCanResubmit === false;
            requestError.upstreamCalled = data.upstreamCalled;
            requestError.billed = data.billed;
            requestError.code = data.code;
            requestError.requestAccepted = data.requestAccepted;
            throw requestError;
          }
          const generatedImage = data.images?.[0];
          const isOwnedGeneratedAsset = Boolean(generatedImage?.assetId && generatedImage?.storageKey);
          // A generated result is a provider reference, never an implicit upload.
          const providerReference = providerMediaUrl(generatedUrl)
            || (generatedImage?.deliveryMode === "provider_url" && generatedUrl.startsWith("/api/media-history/content?recordId=") ? generatedUrl : null);
          if (!isOwnedGeneratedAsset && !providerReference && generatedImage?.deliveryMode !== "inline_ephemeral") throw new RetryableImageFileError("上游未提供可交付的图片链接");
          const stored = {
            url: generatedUrl,
            key: generatedImage?.storageKey,
            width: Number(generatedImage?.width || 0),
            height: Number(generatedImage?.height || 0),
          };
          try {
            const decoded = await browserImageReady(stored.url);
            if (!sameImageRequestCurrent()) return null;
            if (!imageDimensionsMatchAspectRatio(decoded.width, decoded.height, requestSnapshot.aspectRatio)) {
              throw new RetryableImageFileError(`实际图片 ${decoded.width}×${decoded.height} 与 ${requestSnapshot.aspectRatio} 不一致`);
            }
            stored.width = decoded.width;
            stored.height = decoded.height;
          } catch (error) {
            if (!sameImageRequestCurrent()) return null;
            if (error instanceof RetryableImageFileError) throw error;
            if (!isOwnedGeneratedAsset) {
              throw new RetryableImageFileError("上游图片暂时无法预览，原请求仍保留");
            }
            // The server-owned asset is authoritative. A transient signed-URL
            // or browser decode failure is a preview problem, not a failed paid
            // generation; the stored asset can be re-signed without a model call.
            const restored = await readOwnedStoryboardImage({
              assetId: generatedImage?.assetId,
              storageKey: generatedImage?.storageKey,
            }, requestSnapshot.aspectRatio).catch(() => null);
            if (!sameImageRequestCurrent()) return null;
            if (restored) {
              stored.url = restored.url;
              stored.key = restored.storageKey;
              stored.width = restored.width;
              stored.height = restored.height;
            } else {
              throw new RetryableImageFileError("图片已入库，但展示地址暂时无法读取");
            }
          }
          if (!sameImageRequestCurrent()) return null;
          if (generatedImage?.deliveryMode === "inline_ephemeral" && stored.url.startsWith("blob:")) {
            if (!pendingInlineBlob) throw new Error("原始故事板字节未保留，费用收据仍保留。");
            rememberStoryboardBoardBlob(originalBoardBlobsRef.current, stored.url, { owner: userId + "\0" + token, runId: current.id, cardId, recordId: String(generatedImage.recordId || data.recordId || ""), blob: pendingInlineBlob });
            ephemeralImageUrlsRef.current.add(stored.url);
          }
          patchCard(cardId, {
            imageStatus: "done",
            imageReferenceState: !sourceStillCurrent(runRef.current, cardId, requestSnapshot) ? "stale" : requestSnapshot.chainContext
              ? storyboardChainSnapshotMatches(runRef.current, cardId, requestSnapshot) ? runRef.current.cards.find(item => item.id === cardId)?.imageReferenceState : "stale"
              : recovering ? runRef.current.cards.find(item => item.id === cardId)?.imageReferenceState : undefined,
            imageUrl: stored.url,
            imageRecordId: generatedImage?.recordId || data.recordId,
            imageDeliveryMode: generatedImage?.deliveryMode === "inline_ephemeral" ? "inline_ephemeral" : generatedImage?.deliveryMode === "provider_url" ? "provider_url" : undefined,
            imageRef: generatedImage?.deliveryMode === "provider_url" && GeneratedImageReferenceSchema.safeParse({ schema: "generated_image_ref.v1", recordId: generatedImage.recordId || data.recordId }).success ? { schema: "generated_image_ref.v1", recordId: String(generatedImage.recordId || data.recordId) } : undefined,
            imageAssetId: generatedImage?.assetId,
            imageStorageKey: stored.key,
            imageWidth: stored.width,
            imageHeight: stored.height,
            videoSourceImageUrl: undefined,
            imageValidatedAt: Date.now(),
            imageError: undefined,
            imageModelIdUsed: requestSnapshot.modelId,
            imageModelNameUsed: modelName,
            imageRecoveryReady: false,
            imageRetryBlocked: false,
            imagePriceCharged: Number.isFinite(Number(data.cashCharged)) ? Math.max(0, Number(data.cashCharged)) : undefined,
            imageBillingState: data.idempotencyReplayed ? "restored" : "settled",
          });
          pendingInlineBlobUrl = undefined;
          if (!requestSnapshot.strictSingleSubmit) {
            clearBrowserClientAttempt(`storyboard-image:${requestSnapshot.runId}:${requestSnapshot.cardId}`, clientIdempotencyKey);
          }
          setNotice(`任务${card.order}故事板已展示 · ${modelName}`);
          return { cardId, imageUrl: stored.url };
        } catch (error) {
          if (completedInlineReceipt) {
            if (sameImageRequestCurrent()) {
              patchCard(cardId, { ...completedInlineReceipt, imageStatus: "done", imageUrl: undefined, imageRef: undefined,
                imageValidatedAt: undefined, imageRecoveryReady: false, imageRetryBlocked: true,
                imageError: "图片已成功生成且费用收据已保留；当前预览不可用，临时图片无法恢复。不会再次生成或扣费" });
              setNotice(`分段${card.order}已生成；当前预览不可用，费用收据已保留`);
            }
            return null;
          }
          throw error;
        } finally {
          if (pendingInlineBlobUrl) { originalBoardBlobsRef.current.delete(pendingInlineBlobUrl); ephemeralImageUrlsRef.current.delete(pendingInlineBlobUrl); if (pendingInlineRevoke) pendingInlineRevoke(); else URL.revokeObjectURL(pendingInlineBlobUrl); }
        }
      }
      return null;
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string"
          ? String((error as { message: string }).message)
          : "故事板生成失败";
      if (!imageProviderDispatched) {
        rollbackImageSubmission();
        if (sameImageSubmissionScope()) setNotice(`${message}；本次未提交生图，当前编辑和已有结果已保留`);
        return null;
      }
      if (!sameImageRequestCurrent()) return null;
      // Reference/quote preflight failed before creating or dispatching a request.
      // Keep the prior media receipt intact and let the user correct the input.
      if (!clientIdempotencyKey && card.imageRecoveryReady !== true) {
        if (runRef.current.id === current.id) patchCard(cardId, { imageError: message });
        setNotice(`${message}；本次未提交、未扣费，修正后可再次生成`);
        return null;
      }
      const typed = error as Error & {
        confirmedRejected?: boolean;
        upstreamCalled?: boolean;
        billed?: boolean;
        code?: string;
        requestAccepted?: boolean;
      };
      const latestCard = runRef.current.cards.find((item) => item.id === cardId) || card;
      // A pre-claim platform rejection cannot have a status row. Preserve the
      // authoritative POST error instead of replacing it with a not-found retry loop.
      const rejectedBeforeAcceptance = typed.requestAccepted === false
        || typed.code === "IMAGE_REQUEST_SNAPSHOT_INVALID";
      const status = !rejectedBeforeAcceptance && clientIdempotencyKey && clientTraceId
        ? await inspectStoryboardImageAttempt({
            ...latestCard,
            imageClientRequestId: clientIdempotencyKey,
            imageClientTraceId: clientTraceId,
          }).catch(() => null)
        : null;
      if (!sameImageRequestCurrent()) return null;
      const recoveredInlineReceipt = status?.state === "completed" ? storyboardInlineReceiptFields(status) : null;
      if (recoveredInlineReceipt) {
        if (await restoreOwnedBoard(cardId, recoveredInlineReceipt.imageRecordId)) return null;
        if (!sameImageRequestCurrent()) return null;
        const latest = runRef.current.cards.find(item => item.id === cardId);
        const keepMedia = Boolean(latest && latest.imageRecordId === recoveredInlineReceipt.imageRecordId && latest.imageDeliveryMode === "inline_ephemeral" && latest.imageUrl?.startsWith("blob:") && ephemeralImageUrlsRef.current.has(latest.imageUrl) && latest.imageValidatedAt);
        patchCard(cardId, { ...recoveredInlineReceipt, imageStatus: "done", imageUrl: keepMedia ? latest?.imageUrl : undefined, imageRef: undefined,
          imageValidatedAt: keepMedia ? latest?.imageValidatedAt : undefined, imageRecoveryReady: false, imageRetryBlocked: !keepMedia,
          imageError: keepMedia ? undefined : "图片已成功生成且费用收据已保留；临时图片仅原页面可用，当前无法恢复。不会重新生成或扣费" });
        setNotice(`分段${card.order}已生成，费用收据已保留；本次未重新提交`);
        return null;
      }
      const failurePresentation = storyboardImageFailurePresentation(typed, status, message);
      const confirmedRejected = failurePresentation.confirmedRejected;
      if (status?.canRecover === true && requestSnapshot) {
        patchCard(cardId, {
          imageStatus: "running",
          imageValidatedAt: undefined,
          imageRecoveryReady: true,
          imageRetryBlocked: false,
          imageError: status.message || `${message}；系统正在自动完成保存和展示。`,
        });
        setNotice(`分段${card.order}图片已生成，系统正在自动完成保存和展示，不会再次调用模型`);
      } else if (confirmedRejected) {
        if (requestSnapshot && clientIdempotencyKey) {
          clearBrowserClientAttempt(`storyboard-image:${requestSnapshot.runId}:${requestSnapshot.cardId}`, clientIdempotencyKey);
        }
        patchCard(cardId, {
          imageStatus: "failed",
          imageValidatedAt: undefined,
          imageClientRequestId: undefined,
          imageClientTraceId: undefined,
          imageClientRequestFingerprint: undefined,
          imageRequestSnapshot: undefined,
          imageRecoveryReady: false,
          imageRetryBlocked: false,
          imageBillingState: typed.billed === false ? "not_charged" : undefined,
          imageError: failurePresentation.message,
        });
        setNotice(`分段${card.order}生图失败：${failurePresentation.message}`);
      } else {
        patchCard(cardId, {
          imageStatus: status?.state === "processing" ? "running" : "failed",
          imageValidatedAt: undefined,
          imageRecoveryReady: false,
          imageRetryBlocked: true,
          imageError: `${status?.message || message}；原请求已保留，确认前禁止重放。`,
        });
        setNotice(pendingShotImageNotice(card.order));
      }
      return null;
    } finally {
      releaseImageDispatch?.();
      if (imageSubmissionOperationsRef.current.get(cardId) === imageOperation) {
        imageSubmissionOperationsRef.current.delete(cardId);
        imageSubmissionsRef.current.delete(cardId);
      }
    }
  }, [ensureInitialReferencesAdopted, archiveRunSnapshot, imageModels, inspectStoryboardImageAttempt, patchCard, readOwnedStoryboardImage, resolveVisualAssetUrls, restoreOwnedBoard, saveStoryboardProject, token, userId, verifyPlannedDirectorReferences]);

  // Provider output recovery is infrastructure work, not a user command.
  // Reuse the same immutable request key with bounded exponential backoff; the
  // exactly-once store guarantees these attempts never submit the model twice.
  useEffect(() => {
    if (!storageReady || !contextReadyRef.current) return;
    const pendingIds = new Set(run.cards.filter((card) => (
      card.imageRecoveryReady === true
      && !isOwnedStoryboardBoard(card)
      && isStoryboardImageRequestSnapshot(card.imageRequestSnapshot)
    )).map((card) => card.id));
    for (const [cardId, timer] of imageAutoResumeTimersRef.current.entries()) {
      if (pendingIds.has(cardId)) continue;
      window.clearTimeout(timer);
      imageAutoResumeTimersRef.current.delete(cardId);
      imageAutoResumeAttemptsRef.current.delete(cardId);
    }
    for (const card of run.cards) {
      if (!pendingIds.has(card.id) || imageSubmissionsRef.current.has(card.id)
        || imageAutoResumeTimersRef.current.has(card.id)) continue;
      const attempt = imageAutoResumeAttemptsRef.current.get(card.id) || 0;
      // Fast-path retries are bounded. The slower authoritative status poll
      // above remains active afterwards, so a long storage outage cannot spin
      // the browser while the result still completes automatically later.
      if (attempt >= 8) continue;
      const waitMs = Math.min(60_000, 2_000 * (2 ** Math.min(attempt, 5)));
      const timer = window.setTimeout(() => {
        imageAutoResumeTimersRef.current.delete(card.id);
        imageAutoResumeAttemptsRef.current.set(card.id, attempt + 1);
        void generateImage(card.id);
      }, waitMs);
      imageAutoResumeTimersRef.current.set(card.id, timer);
    }
  }, [generateImage, run.cards, storageReady]);

  useEffect(() => () => {
    for (const timer of imageAutoResumeTimersRef.current.values()) window.clearTimeout(timer);
    imageAutoResumeTimersRef.current.clear();
  }, []);

  const pollVideo = useCallback(async (cardId: string, taskId: string, modelId: string, signal: AbortSignal, checkFailedOnce = false) => {
    type StatusPayload = {
      status?: string;
      videoUrl?: string;
      video_url?: string;
      storageUrl?: string;
      progress?: number;
      elapsed?: number;
      message?: string;
      error?: string;
      errorMessage?: string;
      processingStage?: string;
      errorCode?: string;
      taskIdExternal?: string;
      canCancelQueued?: boolean;
      providerAccepted?: boolean;
      providerCompleted?: boolean;
      retryable?: boolean;
      billingState?: string;
      priceCharged?: number;
      startedAt?: string;
      lastSyncedAt?: string;
      lastSyncAgeSeconds?: number | null;
      providerPollFailures?: number;
      mediaAvailable?: boolean;
      mediaUnavailableReason?: string;
    };

    const pollingOwner = userId + "\0" + token;
    const pollingRunId = runRef.current.id;
    const pollingClientRequestId = runRef.current.cards.find(card => card.id === cardId)?.videoClientRequestId;
    const isCurrentVideoTask = () => !signal.aborted && scopeMountedRef.current && contextReadyRef.current
      && !navigationRef.current && imageDownloadOwnerRef.current === pollingOwner && runRef.current.id === pollingRunId
      && runRef.current.cards.some(card => card.id === cardId && card.videoTaskId === taskId
        && card.videoClientRequestId === pollingClientRequestId && (checkFailedOnce
          ? card.videoStatus === "failed" && card.videoRetryable !== true && card.videoTaskModelId === modelId
          : !card.videoMonitoringPaused && isActiveVideoStatus(card.videoStatus)));
    if (!isCurrentVideoTask()) return null;
    const applyStatus = (data: StatusPayload, source: "stream" | "poll") => {
      if (!isCurrentVideoTask()) return { terminal: true, videoUrl: "" };
      rememberVideoConfirmation(pollingRunId, cardId, taskId, data, pollingClientRequestId);
      const now = Date.now();
      const status = normalizeRemoteVideoStatus(data.status);
      const outcome = videoStatusOutcome(data, status);
      if (outcome && !checkFailedOnce) {
        const target = runRef.current.cards.find(card => card.id === cardId);
        const active = batchAuthorizationRef.current;
        const queue = active?.runId === pollingRunId ? active.videoQueue : undefined;
        if (queue?.owns(cardId, pollingClientRequestId)) queue.observe(outcome);
        updateVideoChannel(modelId, outcome, outcome.task_submitted, target?.videoStartedAt ?? 0);
      }
      const videoUrl = data.videoUrl || data.video_url || data.storageUrl || "";
      if (status === "done" && data.mediaAvailable === false) {
        const message = data.errorMessage || (data.mediaUnavailableReason === "source_expired"
          ? "生成已成功，上游视频已确认失效；原任务和账务凭据保留"
          : "生成已成功，当前素材不可播放；原任务和账务凭据保留");
        patchCard(cardId, {
          videoStatus: "done", videoUrl: undefined, videoContentUrl: undefined,
          videoError: message, videoStatusDetail: message, videoProgress: 100,
          videoRetryable: false, videoPollFailures: 0, videoLastCheckedAt: now,
          videoBillingState: data.billingState || "settled",
          videoPriceCharged: confirmedVideoCharge(data.priceCharged),
        });
        setNotice(message);
        return { terminal: true, videoUrl: "" };
      }
      if (status === "done" && videoUrl) {
        const target = runRef.current.cards.find((card) => card.id === cardId);
        if (target?.videoClientRequestId) {
          clearBrowserClientAttempt(`storyboard-video:${runRef.current.id}:${cardId}`, target.videoClientRequestId);
        }
        patchCard(cardId, {
          videoStatus: "done",
          videoUrl,
          videoError: undefined,
          videoProgress: 100,
          videoLastCheckedAt: now,
          videoStatusDetail: "生成成功，播放地址已同步",
          videoPollFailures: 0,
          videoRetryable: false,
          videoBillingState: data.billingState || "settled",
          videoPriceCharged: confirmedVideoCharge(data.priceCharged),
        });
        setNotice(`分段${target?.order || ""}视频生成完成，结果已同步`);
        cacheCompletedStoryboardVideo(taskId);
        return { terminal: true, videoUrl };
      }
      if (status === "failed") {
        const message = friendlyVideoError(data.errorMessage || data.error || data.message || "视频模型生成失败");
        const target = runRef.current.cards.find((card) => card.id === cardId);
        const retryable = confirmedVideoCharge(data.priceCharged) === 0
          && ["failed", "not_required", "submission_failed"].includes(data.billingState || "")
          && (data.retryable === true || (data.billingState === "failed"
          && (data.errorCode === "VIDEO_CONTENT_REJECTED" || data.errorCode === "VIDEO_AUDIO_CONTENT_REJECTED")));
        if (retryable && target?.videoClientRequestId) {
          clearBrowserClientAttempt(`storyboard-video:${runRef.current.id}:${cardId}`, target.videoClientRequestId);
        }
        patchCard(cardId, {
          videoStatus: "failed",
          videoError: message,
          videoLastCheckedAt: now,
          videoStatusDetail: message,
          videoPollFailures: 0,
          videoRetryable: retryable,
          videoBillingState: data.billingState,
          videoPriceCharged: confirmedVideoCharge(data.priceCharged),
          ...(retryable ? { videoClientRequestId: undefined, videoClientRequestFingerprint: undefined } : {}),
        });
        setNotice(`分段${target?.order || ""}视频失败：${message}`);
        return { terminal: true, videoUrl: "" };
      }
      if (status === "cancelled") {
        const target = runRef.current.cards.find((card) => card.id === cardId);
        if (target?.videoClientRequestId) {
          clearBrowserClientAttempt(`storyboard-video:${runRef.current.id}:${cardId}`, target.videoClientRequestId);
        }
        patchCard(cardId, {
          videoStatus: "cancelled",
          videoError: undefined,
          videoLastCheckedAt: now,
          videoStatusDetail: data.errorMessage || data.message || "任务已终止",
          videoPollFailures: 0,
          videoRetryable: true,
          videoBillingState: data.billingState || "not_required",
          videoPriceCharged: confirmedVideoCharge(data.priceCharged),
        });
        setNotice(`分段${target?.order || ""}视频任务已终止`);
        return { terminal: true, videoUrl: "" };
      }

      const nextStatus = status === "queued" ? "queued" : "running";
      const review = storyboardBillingReview(data.billingState);
      if (review || data.processingStage === "billing_review" || data.errorCode === "VIDEO_TOKEN_BILLING_REVIEW") {
        patchCard(cardId, { videoStatus: "running", videoMonitoringPaused: true, videoRetryable: false,
          videoBillingState: review ? data.billingState : "billing_review", videoProgress: undefined,
          videoStatusDetail: review || data.message || "视频已生成，账单待确认，请保留原单。", videoLastCheckedAt: now });
        return { terminal: true, videoUrl: "" };
      }
      const currentCard = runRef.current.cards.find((card) => card.id === cardId);
      const notice = videoWaitNotice({ status: nextStatus === "queued" ? "queued" : "running",
        processingStage: data.processingStage, errorCode: data.errorCode, billingState: data.billingState,
        startedAt: currentCard?.videoStartedAt || data.startedAt }, now);
      if (notice && data.billingState !== "usage_pending") {
        patchCard(cardId, { videoStatus: nextStatus, videoMonitoringPaused: true, videoRetryable: false,
          videoProgress: undefined, videoLifecycle: undefined, videoStatusDetail: notice.detail, videoLastCheckedAt: now });
        return { terminal: true, videoUrl: "" };
      }
      if (Number(data.providerPollFailures) >= 5) {
        const detail = "已暂停自动查询 · " + (data.message || "渠道连续未能返回原单状态，请联系管理员核对。") + " 原单保留，请勿重复生成。";
        patchCard(cardId, { videoStatus: nextStatus, videoMonitoringPaused: true, videoStatusDetail: detail,
          videoPollFailures: Number(data.providerPollFailures), videoLastCheckedAt: now });
        return { terminal: true, videoUrl: "" };
      }
      const providerStartedAt = Date.parse(String(data.startedAt || ""));
      const providerLastSyncedAt = Date.parse(String(data.lastSyncedAt || ""));
      const detail = data.message
        || data.errorMessage
        || (data.processingStage === "trimming"
          ? "视频已生成，正在处理并同步播放地址"
          : nextStatus === "queued"
            ? "生成服务已接收任务，正在分配资源"
            : source === "stream"
              ? "生成服务正在渲染，实时连接正常"
              : "实时连接暂不可用，正在查询任务状态");
      patchCard(cardId, {
        videoStatus: nextStatus,
        videoCanCancelQueued: data.canCancelQueued === true && !data.providerAccepted,
        ...(checkFailedOnce ? { videoMonitoringPaused: true, videoRetryable: false, videoError: undefined } : {}),
        // Keep reported milestones separate from the local time estimate.
        videoProgress: nextStatus === "running" ? data.progress ?? currentCard?.videoProgress : undefined,
        videoStartedAt: currentCard?.videoStartedAt || (Number.isFinite(providerStartedAt) ? providerStartedAt : undefined),
        videoLastCheckedAt: Number.isFinite(providerLastSyncedAt)
          ? providerLastSyncedAt
          : now,
        videoStatusDetail: checkFailedOnce ? "原任务尚未结束。已暂停自动查询，可手动恢复。" : detail,
        ...(data.billingState ? {videoBillingState: data.billingState} : {}),
        videoPollFailures: Math.max(0, Number(data.providerPollFailures) || 0),
      });
      return { terminal: false, videoUrl: "" };
    };

    const streamParams = new URLSearchParams({
      taskId,
      modelId,
      surface: "storyboard-workbench",
    });
    // A failed card with unresolved billing is read-only until the owner
    // obtains a definitive result. A manual check never starts a new stream.
    if (checkFailedOnce) {
      try {
        const { response, data } = await fetchStoryboardJson<StatusPayload>(`/api/video/status?${streamParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` }, signal, cache: "no-store",
        });
        if (!isCurrentVideoTask()) return null;
        if (!response.ok || normalizeRemoteVideoStatus(data.status) === "unknown") {
          setNotice("暂未查到明确结果，原任务已保留，未重新提交。");
          return null;
        }
        const result = applyStatus(data, "poll");
        if (!result.terminal) setNotice("原任务尚未结束，已保留原单，未重新提交。");
        return result.videoUrl || null;
      } catch {
        if (isCurrentVideoTask()) setNotice("原单暂时无法查询，未重新提交。请稍后再查。");
        return null;
      }
    }
    // Keep connections free for project saves, new submissions and playback.
    // startPolling registers each task before invoking this callback. Excess
    // observers read the same owned snapshot without a permanent HTTP stream.
    const useStatusStream = pollingTasksRef.current.size <= 2;
    const monitoringStarted = Date.now();
    if (useStatusStream) {
      let closeStream: (() => void) | undefined;
      try {
        patchCard(cardId, { videoStatusDetail: "正在建立实时状态连接" });
        const stream = await openStoryboardStream(`/api/video/stream?${streamParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
          cache: "no-store",
        });
        closeStream = stream.close;
        const response = stream.response;
        if (!isCurrentVideoTask()) { await response.body?.cancel().catch(() => undefined); return null; }
        if (!response.ok || !response.body) {
          const data = await response.json().catch(() => ({})) as StatusPayload;
          throw new Error(friendlyVideoError(data.error || data.errorMessage || `实时状态连接失败（${response.status}）`, response.status));
        }

        const reader = response.body.getReader();
        const decoder = new SseEventStreamDecoder();
        let terminalVideoUrl: string | null = null;
        let terminalReached = false;
        while (!signal.aborted) {
          if (Date.now() - monitoringStarted >= 15 * 60_000) {
            await reader.cancel().catch(() => undefined);
            break;
          }
          const { done, value } = await readMediaStreamWithDeadline(reader);
          if (!isCurrentVideoTask()) { await reader.cancel().catch(() => undefined); return null; }
          const events = done ? decoder.finish() : decoder.push(value);
          for (const event of events) {
            const data = JSON.parse(event.data || "{}") as StatusPayload;
            if (event.event === "heartbeat") {
              continue;
            }
            if (event.event === "error") {
              const currentCard = runRef.current.cards.find((card) => card.id === cardId);
              const failures = Number(currentCard?.videoPollFailures || 0) + 1;
              patchCard(cardId, {
                videoPollFailures: failures,
                videoStatusDetail: `任务状态查询暂时异常：${friendlyVideoError(data.message || data.error || "未知错误")}，系统会继续重试`,
              });
              continue;
            }
            if (event.event === "warning") {
              patchCard(cardId, { videoStatusDetail: data.message || "任务耗时较长，仍在等待最终结果" });
              continue;
            }
            const applied = applyStatus(data, "stream");
            if (applied.terminal) {
              terminalReached = true;
              terminalVideoUrl = applied.videoUrl || null;
              break;
            }
          }
          if (terminalReached || done) break;
        }
        if (terminalReached) return terminalVideoUrl;
        if (signal.aborted) throw new DOMException("任务已终止", "AbortError");
        throw new Error("实时状态连接提前结束");
      } catch (error) {
        if (!isCurrentVideoTask()) return null;
        if (isAbortError(error) || signal.aborted) throw error;
        patchCard(cardId, {
          videoStatusDetail: `${friendlyVideoError(error instanceof Error ? error.message : "实时连接中断")}，已切换主动查询`,
          videoPollFailures: 1,
        });
      } finally { closeStream?.(); }
    }

    let consecutiveFailures = 0;
    for (let attempt = 0; attempt < (useStatusStream ? 100 : 225); attempt += 1) {
      if (Date.now() - monitoringStarted >= 15 * 60_000) break;
      if (attempt > 0) await abortableDelay(Math.max(VIDEO_POLL_INTERVAL_MS, pollingTasksRef.current.size * 350), signal);
      if (!isCurrentVideoTask()) return null;
      try {
        const params = new URLSearchParams({ taskId, modelId, surface: "storyboard-workbench" });
        const { response, data } = await fetchStoryboardJson<StatusPayload>(`/api/video/status?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
          cache: "no-store",
        });
        if (!isCurrentVideoTask()) return null;
        if (!response.ok) throw new Error(friendlyVideoError(data.error || data.errorMessage || `视频状态查询失败（${response.status}）`, response.status));
        consecutiveFailures = 0;
        const applied = applyStatus(data, "poll");
        if (applied.terminal) return applied.videoUrl || null;
      } catch (error) {
        if (!isCurrentVideoTask()) return null;
        if (isAbortError(error) || signal.aborted) throw error;
        consecutiveFailures += 1;
        const message = friendlyVideoError(error instanceof Error ? error.message : "视频状态查询失败");
        patchCard(cardId, {
          videoLastCheckedAt: Date.now(),
          videoPollFailures: consecutiveFailures,
          videoStatusDetail: `查询异常 ${consecutiveFailures}/5：${message}`,
        });
        if (consecutiveFailures >= 5) throw new Error(`${message}；连续5次未能取得任务状态`);
      }
    }
    throw new Error("长时间未收到最终结果");
  }, [cacheCompletedStoryboardVideo, patchCard, rememberVideoConfirmation, token, updateVideoChannel, userId]);

  const startPolling = useCallback(async (cardId: string, taskId: string, modelId: string, checkFailedOnce = false) => {
    if (pollingTasksRef.current.has(taskId)) return null;
    pollingTasksRef.current.add(taskId);
    if (!checkFailedOnce) patchCard(cardId, { videoMonitoringPaused: undefined });
    const controller = new AbortController();
    videoPollControllersRef.current.set(taskId, controller);
    try {
      return await pollVideo(cardId, taskId, modelId, controller.signal, checkFailedOnce);
    } catch (error) {
      const latest = runRef.current.cards.find(item => item.id === cardId);
      if (controller.signal.aborted || videoPollControllersRef.current.get(taskId) !== controller
        || latest?.videoTaskId !== taskId || !isActiveVideoStatus(latest.videoStatus)) return null;
      const reason = friendlyVideoError(error instanceof Error ? error.message : "暂时无法读取原任务");
      const detail = `已暂停自动查询 · ${reason}。原单保留，恢复查询不会重新提交。`;
      patchCard(cardId, { videoMonitoringPaused: true, videoStatusDetail: detail, videoLastCheckedAt: Date.now() });
      setNotice(`分段 ${latest.order} · ${detail}`);
      return null;
    } finally {
      if (videoPollControllersRef.current.get(taskId) === controller) {
        videoPollControllersRef.current.delete(taskId);
        pollingTasksRef.current.delete(taskId);
      }
    }
  }, [patchCard, pollVideo]);

  const pauseVideoMonitoring = useCallback((cardId: string) => {
    const card = runRef.current.cards.find((item) => item.id === cardId);
    if (!card || !isActiveVideoStatus(card.videoStatus) || !card.videoTaskId) return;
    if (canRemotelyCancelVideoTask(card)) {
      setNotice("该模型支持真实终止，请使用终止生成以同步上游状态");
      return;
    }
    const controller = videoPollControllersRef.current.get(card.videoTaskId);
    controller?.abort();
    videoPollControllersRef.current.delete(card.videoTaskId);
    pollingTasksRef.current.delete(card.videoTaskId);
    const message = "已停止本页等待。该渠道无法撤回，后台继续追踪，交付后按原单结算。可在历史中查看或点继续查询。";
    patchCard(cardId, {
      videoMonitoringPaused: true,
      videoStatusDetail: message,
      videoLastCheckedAt: Date.now(),
    });
    setNotice(`分段${card.order}${message}`);
  }, [canRemotelyCancelVideoTask, patchCard]);

  const cancelVideo = useCallback(async (cardId: string) => {
    const card = runRef.current.cards.find((item) => item.id === cardId);
    if (!card || !isActiveVideoStatus(card.videoStatus)) return;
    const cancellingOwner = userId + "\0" + token;
    const cancellingRunId = runRef.current.id;
    const isCurrentCancellation = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageDownloadOwnerRef.current === cancellingOwner && runRef.current.id === cancellingRunId
      && runRef.current.cards.some(item => item.id === cardId && item.videoClientRequestId === card.videoClientRequestId && item.videoTaskId === card.videoTaskId && isActiveVideoStatus(item.videoStatus));

    if (!canRequestVideoTermination(card)) {
      const message = "原任务缺少可核验的请求编号，暂不能安全终止；系统会继续追踪";
      patchCard(cardId, { videoStatusDetail: message });
      setNotice(message);
      return;
    }
    patchCard(cardId, { videoStatusDetail: "正在核对投递状态并终止任务" });

    try {
      const response = await fetch("/api/video/cancel", {
        method: "POST",
        signal: AbortSignal.timeout(MEDIA_CANCEL_DEADLINE_MS),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE },
        body: JSON.stringify({
          taskId: card.videoTaskId,
          clientRequestId: card.videoClientRequestId,
          projectId: cancellingRunId,
        }),
      });
      const data = await response.json().catch(() => ({})) as {
        success?: boolean;
        status?: string;
        message?: string;
        error?: string;
        upstreamDispatchDetected?: boolean;
        taskId?: string;
      };
      if (!isCurrentCancellation()) return;
      const latest = runRef.current.cards.find((item) => item.id === cardId);
      if (!latest
        || latest.videoClientRequestId !== card.videoClientRequestId
        || latest.videoTaskId !== card.videoTaskId
        || !isActiveVideoStatus(latest.videoStatus)) return;
      const terminalStatus = normalizeRemoteVideoStatus(data.status);
      if (data.success !== true && terminalStatus === "done") {
        patchCard(cardId, { videoStatusDetail: "任务已在终止前完成，正在同步结果" });
        return;
      }
      if (response.status === 409 && terminalStatus === "failed") {
        // Only the owned status endpoint can decide retry and billing eligibility.
        patchCard(cardId, { videoCanCancelQueued: false, videoStatusDetail: "原任务已结束，正在核对结果和费用。" });
        setNotice("原任务已结束，请核对结果和费用后再决定是否重试。");
        return;
      }
      if (!response.ok || data.success !== true || data.status !== "cancelled") {
        const message = (data.error || data.message || "上游未确认终止，原任务仍在追踪。") + " 交付后按原单结算，可在历史中查看，勿重复提交。";
        patchCard(cardId, { videoStatusDetail: message, ...(data.upstreamDispatchDetected ? { videoCanCancelQueued: false } : {}) });
        setNotice(message);
        return;
      }
      patchCard(cardId, {
        videoStatus: "cancelled",
        videoCanCancelQueued: false,
        videoMonitoringPaused: undefined,
        videoTaskId: card.videoTaskId || data.taskId || undefined,
        videoError: undefined,
        videoStatusDetail: data.message || "已终止本次视频任务",
        videoLastCheckedAt: Date.now(),
        videoPollFailures: 0,
        videoRetryable: true,
        videoBillingState: data.upstreamDispatchDetected ? "failed" : "not_required",
        videoPriceCharged: 0,
      });
      if (card.videoClientRequestId) {
        clearBrowserClientAttempt(`storyboard-video:${runRef.current.id}:${cardId}`, card.videoClientRequestId);
      }
      if (card.videoTaskId) videoPollControllersRef.current.get(card.videoTaskId)?.abort();
      videoSubmissionControllersRef.current.get(cardId)?.abort();
      setNotice(`分段${card.order}的视频任务已终止`);
    } catch (error) {
      if (!isCurrentCancellation()) return;
      const message = `取消结果暂未确认，已保留任务追踪：${friendlyVideoError(error instanceof Error ? error.message : "网络暂不可用")}`;
      patchCard(cardId, { videoStatusDetail: message });
      setNotice(message);
      return;
    }
  }, [canRequestVideoTermination, patchCard, token, userId]);

  const cancellingVideoKeys = useRef(new Set<string>());
  const [cancellingVideos, setCancellingVideos] = useState<ReadonlySet<string>>(new Set());
  const requestVideoStop = async (card: WorkbenchCard) => {
    const key = JSON.stringify([userId, run.id, card.id, card.videoClientRequestId, card.videoTaskId]);
    if (cancellingVideoKeys.current.has(key) || !isActiveVideoStatus(card.videoStatus)) return;
    const remote = canRemotelyCancelVideoTask(card);
    const warning = remote ? "将向生成服务申请终止。终止前已经完成的任务仍按原单结算。"
      : "仅能撤回尚未发往生成服务的任务。若已发出，仍会继续追踪，交付后按原单结算。";
    if (!window.confirm(`确认取消分段 ${card.order} 的视频任务？\n${warning}`)) return;
    cancellingVideoKeys.current.add(key);
    setCancellingVideos(new Set(cancellingVideoKeys.current));
    try { await cancelVideo(card.id); }
    finally {
      cancellingVideoKeys.current.delete(key);
      if (scopeMountedRef.current) setCancellingVideos(new Set(cancellingVideoKeys.current));
    }
  };

  const generateVideo = useCallback(async (cardId: string, batchAuthorization?: StoryboardBatchAuthorization, ownsVideoPreparation = false) => {
    const invocationRunId = runRef.current.id;
    const invocationOwner = userId + "\0" + token;
    if (resolveStoryboardExecutionMode(runRef.current) !== "chained" && runRef.current.directorIntake?.phase === "assets") { setNotice("当前正在准备角色三视图，请完成资产并续写分镜后再生成视频。"); return null; }
    if (resolveStoryboardExecutionMode(runRef.current) === "reference" && runRef.current.directorIntake?.phase === "planned") {
      try { collectStoryboardDirectorReferenceBindings(runRef.current, runRef.current.directorIntake.input, "workbench"); }
      catch (error) { setNotice(error instanceof Error ? error.message : "请先逐项确认角色参考图。"); return null; }
    }
    if (initialReferenceBlockedRef.current.has(imageDownloadOwnerRef.current + "\0" + runRef.current.id)) { setNotice("参考采用保存结果尚未确认，请刷新读取原项目核对后再生成视频。"); return null; }
    if (!contextReadyRef.current || navigationRef.current || view !== "workbench") return null;
    let assertPlannedDirectorReferencesCurrent: () => void;
    try { assertPlannedDirectorReferencesCurrent = resolveStoryboardExecutionMode(runRef.current) !== "reference" ? () => undefined : await verifyPlannedDirectorReferences(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "角色原生成回执核验失败，本次未提交。"); return null; }
    if (!scopeMountedRef.current) { setNotice("页面正在切换，请稍后再试"); return null; }
    if (imageDownloadOwnerRef.current !== invocationOwner || runRef.current.id !== invocationRunId) { setNotice("当前账号或项目已变化，请刷新页面后重试"); return null; }
    const current = runRef.current;
    const card = current.cards.find((item) => item.id === cardId);
    const model = videoModels.find((item) => item.id === current.videoModelId);
    const resolvedVideoInputs = model && card ? resolveStoryboardAutomaticVideoInputs(model, card) : null;
    if (batchAuthorization && card?.videoSameRequestKeyRequired) {
      setNotice(`分段${card.order}仍需沿用原请求号，请在本段单独确认重试。`);
      return null;
    }
    if (boardExportLocksRef.current.has(cardId) || card && resolvedVideoInputs?.requiresStoryboardImage && needsStoryboardBoardExport(card)) { setNotice("请先保存分镜图后再生成视频。"); return null; }
    if (videoSubmissionsRef.current.has(cardId) && !ownsVideoPreparation) {
      setNotice(`分段${card?.order || ""}的视频请求已经提交，请勿重复点击`);
      return null;
    }
    if (card && isActiveVideoStatus(card.videoStatus)) { setNotice(`分段${card.order}的视频仍在生成，请等待结果`); return null; }
    if (resolvedVideoInputs?.usesStoryboardImage && card?.continuousImageInputFingerprint && !storyboardProductionImageInputMatch(current, card).matches) {
      setNotice("分镜图与当前提示词、参考或图片模型参数不一致，请重新生成本段分镜图后再制作视频。"); return null;
    }
    if (card?.videoStatus === "failed" && card.videoRetryable !== true) {
      setNotice(`分段${card.order}的原任务或费用尚未确认，请先刷新历史状态，当前不会重复提交`);
      return null;
    }
    if (!token) { setNotice("请先登录后再生成"); return null; }
    if (!model) { setNotice("原视频模型当前不可选，请手动选择视频模型"); return null; }
    if (!card || card.removedFromEditor || !resolvedVideoInputs) return null;
    const cardInputIssue = storyboardCardVideoInputIssue(model, card, current);
    if (cardInputIssue) { setNotice(cardInputIssue); return null; }
    try { assertBatchAuthorization(current, card, "videos", batchAuthorizationRef.current, batchAuthorization); }
    catch (error) { setNotice(error instanceof Error ? error.message : "批量参数已改变，本段未提交"); return null; }
    const imageRatioIssue = resolvedVideoInputs.usesStoryboardImage ? storyboardImageRatioIssue(card, effectiveImageRatio(current), current.ratio, model) : "";
    if (imageRatioIssue) { setNotice(imageRatioIssue); return null; }
    if (model.supportsPrompt && !card.videoPrompt.trim()) { setNotice("请先粘贴图生视频 Prompt"); return null; }
    const { duration, mismatch } = storyboardClipTiming(current, card, model);
    const selectionIssue = storyboardVideoModelSelectionIssue(model, { ratio: current.ratio, duration, resolution: current.videoResolution });
    if (selectionIssue) { setNotice(publicModelSelectionNotice(selectionIssue, "视频模型")); return null; }
    if (card.directorExecution && card.videoPrompt === card.directorExecution.sourceVideoPrompt
      && duration !== card.directorExecution.targetDurationSeconds) {
      setNotice(`导演分镜按${card.directorExecution.targetDurationSeconds}秒编排，当前视频为${duration}秒；请选择匹配时长的模型，或明确修改本段时间线后再提交。`);
      return null;
    }
    // Narration is source metadata here. This silent-video surface does not
    // synthesize speech, so a voiceover reading-speed limit is not applicable.
    const executionPrompt = model.supportsPrompt ? submittedVideoPrompt(compileStoryboardDirectorVideoPrompt(card.videoPrompt, card.directorExecution), model, duration) : "";
    const promptViolation = model.supportsPrompt ? storyboardVideoPromptViolation(card.videoPrompt) : null;
    if (promptViolation) { setNotice(promptViolation); return null; }
    const resolution = effectiveVideoResolution(model, current.videoResolution);
    const contract = current.videoContract;
    if (contract && model.id === contract.modelId && (
      current.ratio !== contract.ratio
      || resolution !== contract.resolution
      || duration !== contract.duration
    )) {
      setNotice(`当前预设需要 ${contract.ratio} / ${contract.duration}秒 / ${contract.resolution}，请检查视频设置`);
      return null;
    }
    if (executionPrompt.length > 4_000) {
      setNotice(`视频 Prompt 加模型护栏后为${executionPrompt.length}字，超过4000字上限，请精简创作 Prompt`);
      return null;
    }
    const submissionVideoInputs = resolveStoryboardAutomaticVideoInputs(model, { ...card, videoPrompt: executionPrompt });
    if (submissionVideoInputs.issue) { setNotice(submissionVideoInputs.issue); return null; }
    const submissionVideoInputIdentity = JSON.stringify(submissionVideoInputs.identity);
    const submissionAspectRatio = resolveAiVideoInputAspectRatio(model, current.ratio, submissionVideoInputs.input);
    const modelName = compactVideoModelName(model);
    const submissionOwner = userId + "\0" + token;
    const submissionInput = batchCardInput(card, "videos");
    const submissionSettings = JSON.stringify([current.videoModelId, current.ratio, current.videoDuration, current.videoDurationMode, current.videoResolution, current.videoContract]);
    const submissionConsent = JSON.stringify(tokenChargeConsentRef.current);
    const sameSubmissionScope = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageDownloadOwnerRef.current === submissionOwner && runRef.current.id === current.id;
    const assertSubmissionCurrent = () => {
      const latest = runRef.current;
      const item = latest.cards.find(candidate => candidate.id === cardId);
      if (!sameSubmissionScope() || videoSubmissionOperationsRef.current.get(cardId) !== videoOperation || !item || item.removedFromEditor || (submissionVideoInputs.usesStoryboardImage && item.imageReferenceState === "stale") || JSON.stringify(resolveStoryboardAutomaticVideoInputs(model, { ...item, videoPrompt: executionPrompt }).identity) !== submissionVideoInputIdentity || batchCardInput(item, "videos") !== submissionInput
        || JSON.stringify([latest.videoModelId, latest.ratio, latest.videoDuration, latest.videoDurationMode, latest.videoResolution, latest.videoContract]) !== submissionSettings
        || JSON.stringify(tokenChargeConsentRef.current) !== submissionConsent) {
        throw new Error("账号、项目、分镜图或视频参数已变化，本次未提交；请重新确认。");
      }
    };
    const submittedAt = Date.now();
    const tokenBilling = resolveVideoTokenBillingConsent(model, tokenChargeConsentRef.current);
    if (model.billingUnit === "token" && !tokenBilling) { setNotice("请明确填写本次每条视频最多自动扣款金额（正数，最多两位小数）"); return null; }
    if (batchAuthorization?.tokenBilling && (tokenBilling?.maxChargeYuan !== batchAuthorization.tokenBilling.maxChargeYuan || tokenBilling?.priceVersion !== batchAuthorization.tokenBilling.priceVersion)) { setNotice("批量确认后的 Token 费率或每条额度已改变，本段未提交"); return null; }
    const quotedPrice = tokenBilling?.maxChargeYuan ?? effectiveVideoCharge(model, resolution, duration);
    if (!Number.isFinite(quotedPrice) || quotedPrice < 0) { setNotice("视频报价尚未确认，本次未提交"); return null; }
    const confirmedClip = batchAuthorization?.clips?.get(cardId);
    if (batchAuthorization && (!confirmedClip || quotedPrice !== confirmedClip.price || duration !== confirmedClip.duration)) { setNotice("批量视频报价已改变，本段未提交"); return null; }
    const channelPause = channelPauseMessage(channelPausesRef.current.get(model.id));
    if (batchAuthorization && channelPause) { setNotice(channelPause); return null; }
    if (!batchAuthorization && (card.videoUrl || channelPause || mismatch || card.videoStatus === "failed" || card.videoStatus === "cancelled") && card.videoSameRequestKeyRequired !== true) {
      const confirmation = [
        mismatch ? "此型号不支持提示词中的 " + mismatch + " 秒，按 " + duration + " 秒提交。" : "",
        channelPause, `确认发起分段${card.order}的新视频任务？`,
        `${modelName} · ${resolution} · ${duration} 秒 · ${tokenBilling ? "每条扣款上限" : "本次报价"} ¥${quotedPrice}`,
        card.videoUrl ? "旧视频将先保存到历史。只想查看原片请取消。" : "",
      ].filter(Boolean).join("\n");
      if (!window.confirm(confirmation)) return null;
    }
    videoSubmissionsRef.current.add(cardId);
    const videoOperation = Symbol(cardId);
    videoSubmissionOperationsRef.current.set(cardId, videoOperation);
    window.setTimeout(() => videoSectionsRef.current[cardId]?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 0);
    const pendingVideoPatch: Partial<WorkbenchCard> = {
      videoStatus: "queued",
      videoUrl: undefined,
      videoError: undefined,
      videoProgress: undefined,
      videoStartedAt: submittedAt,
      videoLastCheckedAt: undefined,
      videoCanCancelQueued: undefined,
      videoStatusDetail: `正在使用 ${modelName} 提交到视频通道`,
      videoPollFailures: 0,
      videoMonitoringPaused: undefined,
      videoTaskId: undefined,
      videoTaskModelId: model.id,
      videoTaskModelName: modelName,
      videoTaskDuration: duration,
      videoSupportsRemoteCancel: model.supportsRemoteCancel === true,
      videoContentUrl: undefined,
      videoLifecycle: undefined,
      videoLifecycleError: undefined,
      videoRetryable: undefined,
      videoSameRequestKeyRequired: undefined,
      videoBillingState: "pending",
      videoPriceCharged: undefined,
    };
    let submissionController: AbortController | undefined;
    let providerSubmissionDispatched = false;
    let releaseVideoDispatch: (() => void) | undefined;
    let confirmedUnsubmitted = false;
    let preparedClientRequestId: string | undefined;
    let rollbackVideoSubmission: () => void = () => undefined;
    const sameVideoRequestCurrent = () => sameSubmissionScope() && videoSubmissionOperationsRef.current.get(cardId) === videoOperation
      && Boolean(preparedClientRequestId && runRef.current.cards.some(item => item.id === cardId && item.videoStatus !== "cancelled" && item.videoClientRequestId === preparedClientRequestId));
    try {
      if (typeof navigator !== "undefined" && navigator.locks) {
        releaseVideoDispatch = await acquireStoryboardDispatch("video", userId, current.id, cardId, navigator.locks);
        assertSubmissionCurrent();
      }
      submissionController = new AbortController();
      videoSubmissionControllersRef.current.set(cardId, submissionController);
      const videoClientRequestFingerprint = await buildClientRequestFingerprint({
        runId: current.id,
        cardId: card.id,
        cardOrder: card.order,
        modelId: model.id,
        prompt: executionPrompt,
        duration,
        aspectRatio: submissionAspectRatio,
        sourceImageAspectRatio: submissionVideoInputs.usesStoryboardImage ? card.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(current) : undefined,
        sourceImageDimensions: submissionVideoInputs.usesStoryboardImage ? [card.imageWidth, card.imageHeight] : undefined,
        referenceAspectRatioPolicy: allowsIndependentReferenceRatio(model) ? "independent" : "same",
        resolution,
        tokenBilling,
        // Keep existing same-key retry fingerprints unchanged for untouched legacy
        // single-image cards. Retained custom inputs bind only the automatic effective identity.
        ...(card.videoInputs === undefined && submissionVideoInputs.usesStoryboardImage ? {
          sourceImage: submissionVideoInputs.requestFields.image_ref
            ? generatedImageReferenceUri(submissionVideoInputs.requestFields.image_ref)
            : submissionVideoInputs.requestFields.image_storage_key || (submissionVideoInputs.requestFields.image_url || "").split("?", 1)[0],
        } : { videoInputs: submissionVideoInputs.identity }),
      });
      assertSubmissionCurrent();
      const videoClientAttemptScope = `storyboard-video:${current.id}:${card.id}`;
      const videoClientAttempt = resolveStoryboardVideoSameKeyRetryAttempt({
        currentFingerprint: videoClientRequestFingerprint,
        previousRequestId: card.videoClientRequestId,
        previousFingerprint: card.videoClientRequestFingerprint,
        sameRequestKeyRequired: card.videoSameRequestKeyRequired,
      }) ?? resolveBrowserClientAttempt({
        storageKey: videoClientAttemptScope,
        fingerprint: videoClientRequestFingerprint,
        prefix: "sbw-video",
        previousRequestId: card.videoClientRequestId,
        previousFingerprint: card.videoClientRequestFingerprint,
        previousTerminal: card.videoSameRequestKeyRequired !== true && (card.videoStatus === "done" || card.videoStatus === "cancelled"
          || card.videoStatus === "failed" && card.videoRetryable === true),
      });
      const stableVideoClientRequestId = videoClientAttempt.clientRequestId;
      preparedClientRequestId = stableVideoClientRequestId;
      assertBatchSnapshotCurrent(runRef.current, cardId, "videos", batchAuthorization);
      // Keep the last usable result until consent, local reference validation and
      // durable request-identity preparation have all succeeded.
      if (card.videoUrl) {
        if (await archiveRunSnapshot(`分段${card.order}重新生成视频前`) === false)
          throw new Error("旧视频未能存入历史，请先保存项目。");
        assertSubmissionCurrent();
      }
      setNotice(`分段${card.order}正在使用 ${modelName} 提交视频任务`);
      const videoSubmissionPatch: Partial<WorkbenchCard> = {
        continuousVideoInputFingerprint: storyboardAutomaticVideoProductionFingerprint(current, card, card.continuousImageInputFingerprint ? card.imageRequestSnapshot : undefined),
        videoClientRequestId: stableVideoClientRequestId,
        videoClientRequestFingerprint,
      };
      const beforeSave = runRef.current;
      const beforeCard = beforeSave.cards.find(item => item.id === cardId)!;
      const writtenPatch = { ...pendingVideoPatch, ...videoSubmissionPatch };
      rollbackVideoSubmission = () => {
        if (!sameVideoRequestCurrent()) return;
        const latest = runRef.current;
        const target = latest.cards.find(item => item.id === cardId)!;
        const restored = { ...target } as unknown as Record<string, unknown>;
        const previous = beforeCard as unknown as Record<string, unknown>;
        for (const [field, written] of Object.entries(writtenPatch)) {
          if (!Object.is(restored[field], written)) continue;
          if (previous[field] === undefined) delete restored[field]; else restored[field] = previous[field];
        }
        const otherSubmission = latest.cards.some(item => item.id !== cardId
          && ((item.imageSubmittedAt || 0) >= submittedAt || (item.videoStartedAt || 0) >= submittedAt));
        const next = { ...latest, updatedAt: Date.now(),
          ...(latest.lastSubmittedAt === submittedAt && !otherSubmission ? { lastSubmittedAt: beforeSave.lastSubmittedAt } : {}),
          cards: latest.cards.map(item => item.id === cardId ? restored as unknown as WorkbenchCard : item) };
        runRef.current = next; setRun(next);
      };
      const submissionRun: WorkbenchRun = {
        ...beforeSave,
        lastSubmittedAt: submittedAt,
        updatedAt: Date.now(),
        // `patchCard` schedules a React state update. Build the durable
        // pre-dispatch snapshot from the same pending patch explicitly so the
        // account project records queued/running state even when React batches
        // that update with the provider request.
        cards: beforeSave.cards.map((item) => item.id === cardId
          ? { ...item, ...pendingVideoPatch, ...videoSubmissionPatch }
          : item),
      };
      runRef.current = submissionRun;
      setRun(submissionRun);
      const projectSaved = await saveStoryboardProject(createStoryboardPersistenceSnapshot(submissionRun), true);
      if (!sameVideoRequestCurrent()) return null;
      assertSubmissionCurrent();
      if (!projectSaved) {
        throw new Error("视频请求与项目绑定尚未保存确认，本次未提交；原图片、已有视频和原请求信息均已保留。");
      }
      submittedRunIdsRef.current.add(submissionRun.id);
      assertBatchSnapshotCurrent(runRef.current, cardId, "videos", batchAuthorization);
      assertPlannedDirectorReferencesCurrent();
      if (batchAuthorization?.videoQueue) {
        batchAuthorization.videoQueue.bind(cardId, stableVideoClientRequestId);
        setUnsentVideos(count => Math.max(0, count - 1));
      }
      providerSubmissionDispatched = true;
      const submitted = await fetchStoryboardJson("/api/video/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": stableVideoClientRequestId,
          [STORYBOARD_WORKSPACE_HEADER]: STORYBOARD_WORKSPACE_SURFACE,
        },
        signal: submissionController.signal,
        body: JSON.stringify({
          model_id: model.id,
          ...(tokenBilling ? { tokenBilling } : {}),
          ...(!tokenBilling ? { quoted_video_charge_fen: videoChargeInMinorUnits(quotedPrice) } : {}),
          prompt: executionPrompt,
          ...submissionVideoInputs.requestFields,
          duration,
          aspect_ratio: submissionAspectRatio,
          resolution_tier: resolution,
          task_label: `分镜工作台分段${card.order}`,
          batch_id: current.id,
          // 批次名用于历史分组标题：用项目/文案标题，避免所有批次都显示同一个内部 key。
          batch_topic: (current.title || "").trim() || "分镜制作",
          card_index: card.order,
          surface: "storyboard-workbench",
          client_request_id: stableVideoClientRequestId,
        }),
      }, { timeoutMs: STORYBOARD_VIDEO_SUBMIT_DEADLINE_MS, message: "视频提交等待超时，正在保留原请求并核对受理结果" });
      const response = submitted.response;
      const data = submitted.data as {
        task_id?: string;
        business_task_id?: string;
        model_id?: string;
        content_url?: string;
        status?: string;
        processing_stage?: string;
        video_url?: string;
        error?: string;
        error_code?: string;
        message?: string;
        task_submitted?: boolean | null;
        trace_id?: string;
        retryable?: boolean;
        billing_state?: string;
        price?: number;
      };
      if (!sameVideoRequestCurrent()) return null;
      videoSubmissionControllersRef.current.delete(cardId);
      updateVideoChannel(model.id, data, response.ok && hasVideoAcceptance(data), submittedAt);
      if (typeof data.business_task_id === "string" && data.business_task_id) localVideoInternalIdsRef.current.add(data.business_task_id);
      if (batchAuthorization?.videoQueue) batchAuthorization.videoQueue.observe(data);
      if (data.status === "failed" && data.task_submitted === false && card.videoStatus === "done" && card.videoUrl) {
        confirmedUnsubmitted = true;
        throw new Error(data.error || data.message || "本次重做未提交");
      }
      if (data.status === "failed" && (data.business_task_id || data.task_id)) {
        const message = friendlyVideoError(data.error || data.message || "所选模型生成失败", response.status);
        const retryable = data.retryable === true && confirmedVideoCharge(data.price) === 0
          && (["failed", "not_required"].includes(data.billing_state || "")
            || (data.task_submitted === false && data.billing_state === "submission_failed"));
        if (retryable) clearBrowserClientAttempt(videoClientAttemptScope, stableVideoClientRequestId);
        patchCard(cardId, {
          videoStatus: "failed", videoError: message, videoStatusDetail: message,
          videoTaskId: data.business_task_id || data.task_id, videoTaskModelId: model.id,
          ...(retryable ? { videoClientRequestId: undefined, videoClientRequestFingerprint: undefined } : {}),
          videoRetryable: retryable,
          videoBillingState: data.billing_state,
          videoPriceCharged: confirmedVideoCharge(data.price),
          videoLastCheckedAt: Date.now(),
        });
        setNotice(`分段${card.order}视频失败：${message}`);
        return null;
      }
      const trackingTaskId = data.business_task_id || data.task_id || "";
      rememberVideoConfirmation(current.id, cardId, trackingTaskId, data, stableVideoClientRequestId);
      if (!response.ok && data.task_submitted === true && trackingTaskId) {
        patchCard(cardId, {
          videoStatus: "running",
          videoTaskId: trackingTaskId,
          videoTaskModelId: model.id,
          videoContentUrl: data.content_url || undefined,
          videoLastCheckedAt: Date.now(),
          videoStatusDetail: data.message || "上游已受理，正在继续追踪原任务",
          videoRetryable: false,
          videoBillingState: data.billing_state || "pending",
        });
        setNotice(`分段${card.order}上游已受理，正在继续追踪原任务，不会重复提交`);
        return await startPolling(cardId, trackingTaskId, model.id);
      }
      if (!response.ok) {
        if (["MODEL_CHANNEL_UNAVAILABLE", "STORYBOARD_VIDEO_QUOTE_REQUIRED", "STORYBOARD_VIDEO_QUOTE_CHANGED", "VIDEO_TOKEN_PRICE_VERSION_CHANGED", "STORYBOARD_VIDEO_MODEL_RETIRED"].includes(data.error_code || "")) {
          setModelCatalogReloadKey(value => value + 1);
        }
        confirmedUnsubmitted = data.task_submitted === false;
        const trace = typeof data.trace_id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(data.trace_id)
          ? " · 查询编号 " + data.trace_id.slice(0, 8) : "";
        throw new Error(storyboardVideoErrorMessage(data.error || data.message || `视频任务提交失败（${response.status}）`, response.status, data.error_code) + trace);
      }
      if (data.status === "completed" && data.video_url) {
        clearBrowserClientAttempt(videoClientAttemptScope, stableVideoClientRequestId);
        patchCard(cardId, {
          videoStatus: "done",
          videoUrl: data.video_url,
          videoProgress: 100,
          videoLastCheckedAt: Date.now(),
          videoStatusDetail: "已同步完成结果",
          videoTaskId: trackingTaskId || undefined,
          videoTaskModelId: model.id,
          videoContentUrl: data.content_url || undefined,
          videoRetryable: false,
          videoBillingState: data.billing_state || "settled",
          videoPriceCharged: confirmedVideoCharge(data.price),
        });
        setNotice(`分段${card.order}视频生成完成 · ${modelName}`);
        if (data.business_task_id) cacheCompletedStoryboardVideo(data.business_task_id);
        return data.video_url;
      }
      if (data.status === "cancelled") {
        clearBrowserClientAttempt(videoClientAttemptScope, stableVideoClientRequestId);
        patchCard(cardId, {
          videoStatus: "cancelled",
          videoError: undefined,
          videoStatusDetail: data.message || "任务已终止",
          videoTaskId: data.business_task_id || data.task_id,
          videoTaskModelId: model.id,
          videoLastCheckedAt: Date.now(),
          videoPollFailures: 0,
          videoRetryable: true,
          videoBillingState: data.billing_state || "failed",
          videoPriceCharged: confirmedVideoCharge(data.price),
        });
        setNotice(`分段${card.order}的视频任务已终止`);
        return null;
      }
      if (!trackingTaskId) throw new Error("视频通道没有返回任务编号");
      const submittedModelId = model.id;
      const contentUrl = data.content_url || "";
      const submittedStatus = normalizeRemoteVideoStatus(data.status);
      patchCard(cardId, {
        videoStatus: submittedStatus === "queued" || submittedStatus === "unknown" ? "queued" : "running",
        videoTaskId: trackingTaskId,
        videoTaskModelId: submittedModelId,
        videoCanCancelQueued: data.processing_stage === "queued" && response.status === 202 && !hasVideoAcceptance(data),
        videoContentUrl: contentUrl,
        videoLastCheckedAt: Date.now(),
        videoStatusDetail: data.message || "任务已提交，等待实时状态",
        videoRetryable: false,
        videoBillingState: data.billing_state || "pending",
      });
      return await startPolling(cardId, trackingTaskId, submittedModelId);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "视频生成失败";
      const message = rawMessage.startsWith("VIDEO_RETRY_")
        ? "原请求必须沿用同一请求号和相同参数；当前图片或参数已改变，或原请求信息不完整。请恢复原参数并查询原请求后再确认，本次未提交。"
        : friendlyVideoError(rawMessage);
      if (!sameSubmissionScope()) return null;
      const latest = runRef.current.cards.find(item => item.id === cardId);
      if (!providerSubmissionDispatched) {
        if (preparedClientRequestId && card.videoSameRequestKeyRequired !== true) clearBrowserClientAttempt(`storyboard-video:${current.id}:${card.id}`, preparedClientRequestId);
        rollbackVideoSubmission();
        setNotice(`分段${card.order}本次未提交：${message}${card.videoUrl ? "。已有视频已保留" : ""}`);
        return null;
      }
      if (!sameVideoRequestCurrent()) return null;
      if (isAbortError(error) || latest?.videoStatus === "cancelled") return null;
      if (providerSubmissionDispatched && !confirmedUnsubmitted && latest?.videoStatus !== "failed" && latest?.videoStatus !== "done") {
        patchCard(cardId, { videoStatus: latest?.videoTaskId ? "running" : "queued", videoError: undefined,
          videoStatusDetail: `结果暂未确认，已保留原任务：${message}`, videoLastCheckedAt: Date.now() });
        setNotice(`分段${card.order}结果暂未确认，正在保留原任务追踪`);
        return null;
      }
      if (confirmedUnsubmitted) {
        const scope = `storyboard-video:${current.id}:${card.id}`;
        clearBrowserClientAttempt(scope, latest?.videoClientRequestId);
        if (card.videoStatus === "done" && card.videoUrl) {
          rollbackVideoSubmission();
          setNotice(`分段${card.order}重做未提交，已保留原视频。${message}`);
          return null;
        }
        patchCard(cardId, {
          videoStatus: "failed",
          videoError: message,
          videoStatusDetail: message,
          videoLastCheckedAt: Date.now(),
          videoClientRequestId: undefined,
          videoClientRequestFingerprint: undefined,
          videoSameRequestKeyRequired: undefined,
          videoRetryable: true,
          videoBillingState: "not_required",
          videoPriceCharged: 0,
        });
      } else {
        patchCard(cardId, { videoStatus: "failed", videoError: message, videoStatusDetail: message, videoLastCheckedAt: Date.now(), videoRetryable: false });
      }
      setNotice(`分段${card.order}视频失败：${message}`);
      return null;
    } finally {
      releaseVideoDispatch?.();
      if (videoSubmissionControllersRef.current.get(cardId) === submissionController) videoSubmissionControllersRef.current.delete(cardId);
      if (videoSubmissionOperationsRef.current.get(cardId) === videoOperation) {
        videoSubmissionOperationsRef.current.delete(cardId);
        videoSubmissionsRef.current.delete(cardId);
      }
    }
  }, [archiveRunSnapshot, cacheCompletedStoryboardVideo, patchCard, rememberVideoConfirmation, saveStoryboardProject, startPolling, token, updateVideoChannel, userId, videoModels, verifyPlannedDirectorReferences]);

  const prepareAndGenerateVideo = useCallback(async (cardId: string, batchAuthorization?: StoryboardBatchAuthorization): Promise<string | null> => {
    const current = runRef.current;
    const card = current.cards.find(item => item.id === cardId);
    const model = videoModels.find(item => item.id === current.videoModelId);
    if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || view !== "workbench" || !card || !token) return null;
    if (!model) { setNotice("原视频模型当前不可选，请手动选择视频模型"); return null; }
    if (videoSubmissionsRef.current.has(cardId) || boardExportLocksRef.current.has(cardId) || isActiveVideoStatus(card.videoStatus)) return null;
    if (resolveStoryboardAutomaticVideoInputs(model, card).usesStoryboardImage && imageAttemptNeedsResolution(card)) {
      setNotice("原分镜请求或费用尚未确认，请先查原生图任务。本次未提交视频。"); return null;
    }
    if (card.videoStatus === "failed" && card.videoRetryable !== true) { setNotice("原视频请求或费用尚未确认，请先查询原任务；本次未提交。"); return null; }
    const resolvedVideoInputs = resolveStoryboardAutomaticVideoInputs(model, card);
    const cardInputIssue = storyboardCardVideoInputIssue(model, card, current);
    if (cardInputIssue) { setNotice(cardInputIssue); return null; }
    const needsBoardSave = resolvedVideoInputs.requiresStoryboardImage && needsStoryboardBoardExport(card);
    const issue = storyboardVideoModelSelectionIssue(model, { ratio: current.ratio, duration: storyboardClipTiming(current, card, model).duration, resolution: current.videoResolution })
      || (resolvedVideoInputs.usesStoryboardImage ? storyboardImageRatioIssue(card, effectiveImageRatio(current), current.ratio, model) : "")
      || (model.supportsPrompt && !card.videoPrompt.trim() ? "请先填写本段视频提示词。" : "")
      || (model.supportsPrompt ? storyboardVideoPromptViolation(card.videoPrompt) : "");
    if (issue) { setNotice(publicModelSelectionNotice(issue, "视频模型")); return null; }
    const owner = userId + "\0" + token;
    const identity = () => {
      const latest = runRef.current;
      const item = latest.cards.find(candidate => candidate.id === cardId);
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || imageDownloadOwnerRef.current !== owner || latest.id !== current.id || !item) return null;
      return JSON.stringify([owner, latest.id, item.id, item.imageRecordId, item.imageWidth, item.imageHeight, item.imageRequestSnapshot,
        item.imageReferenceState, item.visualAssetRefs, item.referenceImageUrls, item.videoPrompt, item.videoStatus, item.videoTaskId,
        item.videoClientRequestId, item.videoClientRequestFingerprint,
        needsBoardSave ? resolvedVideoInputs.identity : resolveStoryboardAutomaticVideoInputs(model, item).identity,
        latest.videoModelId, latest.ratio, latest.videoDuration, latest.videoDurationMode,
        latest.videoResolution, latest.videoContract, tokenChargeConsentRef.current]);
    };
    try {
      assertBatchSnapshotCurrent(current, cardId, "videos", batchAuthorization);
      return await prepareStoryboardVideo({ cardId, locks: videoSubmissionsRef.current, identity, needsSave: needsBoardSave,
        save: () => saveBoardForVideo(cardId, true), submit: () => {
          if (batchAuthorization) {
            if (runRef.current.id !== batchAuthorization.runId || batchSettings(runRef.current, "videos") !== batchAuthorization.settings) throw new Error("批量视频参数已改变，本段未提交。");
            const prepared = runRef.current.cards.find(item => item.id === cardId);
            if (!prepared) throw new Error("分镜卡片已移除，本段未提交。");
            // The shared preparation guard verified the same image/request.
            // Only its durable URL/asset binding changed during owned export.
            batchAuthorization.inputs.set(cardId, batchCardInput(prepared, "videos"));
          }
          return generateVideo(cardId, batchAuthorization, true);
        },
        onPreparing: preparing => { if (scopeMountedRef.current) setPreparingVideoIds(ids => { const next = new Set(ids); if (preparing) next.add(cardId); else next.delete(cardId); return next; }); },
      });
    } catch (error) { if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner) setNotice(error instanceof Error ? error.message : "视频准备未确认，本次未提交。"); return null; }
  }, [generateVideo, saveBoardForVideo, token, userId, videoModels, view]);

  const reconcileVideoRequest = useCallback(async (cardId: string, source: "auto" | "manual" = "manual") => {
    const reconciliationRunId = runRef.current.id;
    const reconciliationOwner = imageDownloadOwnerRef.current;
    const card = runRef.current.cards.find((item) => item.id === cardId);
    const clientRequestId = String(card?.videoClientRequestId || "");
    if (!card || !clientRequestId || card.videoTaskId || videoSubmissionsRef.current.has(cardId)
      || !contextReadyRef.current || navigationRef.current || !isActiveVideoStatus(card.videoStatus)) return null;
    const wasPaused = card.videoMonitoringPaused === true;
    if (wasPaused && source === "auto") return null;
    const currentRequest = () => {
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current
        || imageDownloadOwnerRef.current !== reconciliationOwner || runRef.current.id !== reconciliationRunId) return;
      return runRef.current.cards.find(item => item.id === cardId && item.videoClientRequestId === clientRequestId
        && (item.videoMonitoringPaused === true) === wasPaused && videoNeedsRequestReconciliation(item));
    };
    const reconciliationKey = JSON.stringify([reconciliationOwner, reconciliationRunId, cardId, clientRequestId]);
    if (videoRequestReconciliationsRef.current.has(reconciliationKey)) return null;
    const receiptExpired = () => Boolean(card.videoStartedAt && Date.now() - card.videoStartedAt >= 15 * 60_000);
    const recordUnresolved = (message: string, stop = false) => {
      const latest = currentRequest();
      if (!latest) return;
      const failures = (latest.videoPollFailures || 0) + 1;
      const pause = wasPaused || stop || failures >= 5 || receiptExpired();
      patchCard(cardId, {
        videoStatus: "queued", videoError: undefined, videoRetryable: false,
        videoPollFailures: failures, videoMonitoringPaused: pause || undefined,
        videoStatusDetail: pause ? `已暂停自动查询，原请求和费用待确认。可单次查原单。${message}` : message,
        videoLastCheckedAt: Date.now(),
      }, undefined, run => run.id === reconciliationRunId && run.cards.some(item =>
        item.id === cardId && item.videoClientRequestId === clientRequestId && videoNeedsRequestReconciliation(item)
        && (item.videoMonitoringPaused === true) === wasPaused));
      if (source === "manual") setNotice(`分段${latest.order}的原请求仍待确认，未重新提交`);
    };
    if (source === "auto" && receiptExpired()) {
      recordUnresolved("自动核对已满 15 分钟。", true);
      return null;
    }
    videoRequestReconciliationsRef.current.add(reconciliationKey);
    patchCard(cardId, {
      videoStatusDetail: source === "auto" ? "正在自动核对原视频请求是否已建立任务" : "正在查询原视频请求状态",
      videoLastCheckedAt: Date.now(),
    });
    try {
      const params = new URLSearchParams({ clientRequestId, surface: "storyboard-workbench",
        projectId: reconciliationRunId, cardOrder: String(card.order) });
      const result = await fetchStoryboardJson(`/api/video/request-status?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const response = result.response;
      const data = result.data as {
        found?: boolean;
        taskId?: string;
        businessTaskId?: string;
        modelId?: string;
        status?: string;
        canResubmit?: boolean;
        sameRequestKeyRequired?: boolean;
        message?: string;
        error?: string;
        billingState?: string;
        priceCharged?: number;
      };
      if (!response.ok) {
        const auth = response.status === 401 || response.status === 403;
        recordUnresolved(auth ? "请检查登录状态和查询权限。" : friendlyVideoError(data.error || data.message || `原视频请求查询失败（${response.status}）`),
          auth || response.status === 404 || response.status === 429);
        return null;
      }
      const latest = currentRequest();
      if (!latest) return null;
      if (data.found) {
        const taskId = String(data.businessTaskId || data.taskId || "");
        const modelId = String(data.modelId || latest.videoTaskModelId || "");
        if (!taskId || !modelId) throw new Error("原视频任务存在，但任务编号或模型编号不完整");
        if (latest.videoTaskModelId && latest.videoTaskModelId !== modelId) {
          recordUnresolved("原视频任务的模型与本段记录不一致，请先核对原单。", true);
          return null;
        }
        if (typeof data.businessTaskId === "string" && data.businessTaskId) localVideoInternalIdsRef.current.add(data.businessTaskId);
        const remoteStatus = normalizeRemoteVideoStatus(data.status);
        const remainPaused = wasPaused && !["done", "failed", "cancelled"].includes(remoteStatus);
        patchCard(cardId, {
          videoStatus: remoteStatus === "running" ? "running" : "queued",
          videoPollFailures: 0, videoMonitoringPaused: remainPaused || undefined,
          videoTaskId: taskId,
          videoTaskModelId: modelId,
          videoError: undefined,
          videoRetryable: false,
          videoSameRequestKeyRequired: undefined,
          videoBillingState: data.billingState || latest.videoBillingState || "pending",
          videoPriceCharged: confirmedVideoCharge(data.priceCharged) ?? latest.videoPriceCharged,
          videoStatusDetail: remainPaused ? "已找回原任务。自动查询仍暂停，可选择恢复查询。" : "已找回原视频任务，正在继续查询结果",
          videoLastCheckedAt: Date.now(),
        });
        setNotice(`分段${latest.order}已找回原视频任务，不会重复提交`);
        if (remainPaused) return null;
        return await startPolling(cardId, taskId, modelId);
      }
      if (data.found === false && data.canResubmit === true && data.sameRequestKeyRequired === true) {
        patchCard(cardId, {
          videoStatus: "failed",
          videoError: "暂未查到原任务。可使用原请求号重试，费用以原单结算为准。",
          videoMonitoringPaused: undefined,
          videoPollFailures: 0,
          videoStatusDetail: data.message || "未发现持久任务，可沿用原请求号人工重试",
          videoLastCheckedAt: Date.now(),
          videoRetryable: true,
          videoSameRequestKeyRequired: true,
          videoBillingState: latest.videoBillingState,
          videoPriceCharged: latest.videoPriceCharged,
        });
        setNotice(`分段${latest.order}暂未查到视频任务，可沿用原请求号手动重试`);
        return null;
      }
      recordUnresolved(data.message || "原视频请求仍待确认，请稍后再次刷新状态");
      return null;
    } catch (error) {
      const latest = currentRequest();
      if (!latest) return null;
      const message = friendlyVideoError(error instanceof Error ? error.message : "原视频请求查询失败");
      recordUnresolved(`状态查询暂不可用，原请求仍被保护。${message}`);
      return null;
    } finally {
      videoRequestReconciliationsRef.current.delete(reconciliationKey);
    }
  }, [patchCard, startPolling, token]);

  const resumeVideoMonitoring = useCallback(async (cardId: string) => {
    const card = runRef.current.cards.find((item) => item.id === cardId);
    if (!card || !isActiveVideoStatus(card.videoStatus)) return null;
    patchCard(cardId, {
      videoMonitoringPaused: undefined,
      videoStatusDetail: "正在恢复原任务状态查询，不会重新提交",
      videoLastCheckedAt: Date.now(),
    });
    if (card.videoTaskId && card.videoTaskModelId) {
      setNotice(`分段${card.order}正在继续查询原视频任务`);
      try {
        return await startPolling(cardId, card.videoTaskId, card.videoTaskModelId);
      } catch (error) {
        if (isAbortError(error)) return null;
        const message = friendlyVideoError(error instanceof Error ? error.message : "视频状态读取失败");
        patchCard(cardId, {
          videoStatusDetail: `结果暂未确认，保留原任务：${message}`,
          videoLastCheckedAt: Date.now(),
        });
        setNotice(`分段${card.order}状态查询暂不可用，未重新提交`);
        return null;
      }
    }
    if (card.videoClientRequestId) return await reconcileVideoRequest(cardId, "manual");
    return null;
  }, [patchCard, reconcileVideoRequest, startPolling]);

  const awaitingVideoReceipt = run.cards.some(card => !card.videoMonitoringPaused && videoNeedsRequestReconciliation(card));
  useEffect(() => {
    if (!token || !storageReady || !awaitingVideoReceipt) return;
    // Retry only the idempotent lookup. Keep the timer independent of progress
    // updates on other shots and let the in-flight set coalesce manual refreshes.
    const check = () => {
      if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || runRef.current.id !== run.id) return;
      for (const card of runRef.current.cards) {
        if (!card.videoMonitoringPaused && videoNeedsRequestReconciliation(card)) {
          void reconcileVideoRequest(card.id, "auto");
        }
      }
    };
    check();
    const timer = window.setInterval(check, VIDEO_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [awaitingVideoReceipt, reconcileVideoRequest, run.id, storageReady, token]);

  useEffect(() => {
    if (!token || !storageReady || !contextReadyRef.current) return;
    for (const card of run.cards) {
      if (card.videoMonitoringPaused === true) continue;
      if (isActiveVideoStatus(card.videoStatus) && !card.videoTaskId && !videoSubmissionsRef.current.has(card.id)) {
        if (card.videoClientRequestId) continue;
        const message = "提交结果暂未确认，已保留原请求编号；请从历史记录核对，勿重复生成";
        if (card.videoStatusDetail === message) continue;
        patchCard(card.id, {
          videoStatus: "queued",
          videoError: undefined,
          videoStatusDetail: message,
          videoLastCheckedAt: Date.now(),
        });
        continue;
      }
      if ((card.videoStatus === "queued" || card.videoStatus === "running") && card.videoTaskId) {
        const modelId = card.videoTaskModelId;
        if (!modelId) continue;
        void startPolling(card.id, card.videoTaskId, modelId)
          .catch((error) => {
            const latest = runRef.current.cards.find(item => item.id === card.id);
            if (isAbortError(error) || runRef.current.id !== run.id || !latest || latest.videoMonitoringPaused
              || latest.videoTaskId !== card.videoTaskId || !isActiveVideoStatus(latest.videoStatus)) return;
            const message = friendlyVideoError(error instanceof Error ? error.message : "视频状态读取失败");
            patchCard(card.id, { videoStatusDetail: `结果暂未确认，保留原任务：${message}`, videoLastCheckedAt: Date.now() });
          });
      }
    }
  }, [patchCard, run.cards, run.id, startPolling, storageReady, token]);

  useEffect(() => {
    const plan = run.visualAssetPlan;
    if (plan?.mode !== "selected" || !plan.assets.length || !token) return;
    let alive = true;
    void resolveVisualAssetUrls(plan).then(urls => {
      if (!alive) return;
      setResolvedVisualAssetPlan({ projectId: run.id, plan, urls });
      const restored: OwnedVisualAsset[] = plan.assets.flatMap(asset => {
        const url = urls.find(item => item.assetId === asset.source?.assetId);
        if (!asset.source || !url) return [];
        return [{ assetId: asset.source.assetId, planId: asset.id, previewUrl: url.previewUrl, name: asset.name, prompt: asset.referencePrompts[0]?.prompt,
          role: asset.role, historyRecordId: asset.source.historyRecordId, storageKey: asset.source.storageKey, projectId: run.id,
          modelId: asset.source.modelId, modelName: asset.source.modelName, quotedPrice: asset.source.quotedPrice,
          tags: asset.tags, customCategory: asset.customCategory, source: asset.source.kind === "platform-preset" ? "platform-preset" : "personal",
          presetId: asset.source.presetId, presetRevision: asset.source.presetRevision, saved: asset.source.librarySaved === true || asset.source.kind === "platform-preset" }];
      });
      setVisualAssetCandidates(current => [
        ...current.map(existing => {
          const refreshed = restored.find(item => item.assetId === existing.assetId);
          return refreshed ? { ...existing, previewUrl: refreshed.previewUrl } : existing;
        }),
        ...restored.filter(item => !current.some(existing => existing.assetId === item.assetId)),
      ]);
    });
    return () => { alive = false; };
  }, [resolveVisualAssetUrls, run.id, run.visualAssetPlan, token]);

  // 批量生产仍是工作台的正式生产入口。每一批冻结项目、模型、参数、
  // 报价和卡片输入，并把同一授权对象传入单卡提交门禁，防止参数变化
  // 或组件重复点击造成重复派发。
  const runImageBatch = useCallback(async (cardIds: string[], authorization: StoryboardBatchAuthorization) => {
    const current = () => scopeMountedRef.current && batchAuthorizationRef.current === authorization
      && runRef.current.id === authorization.runId && batchSettings(runRef.current, "images") === authorization.settings;
    const planned = runRef.current;
    const dependencies = new Map<string, string>();
    for (const id of cardIds) {
      const item = planned.cards.find(c => c.id === id)!;
      const link = planShot(planned, id, referenceLimit, plannedImageReferences(planned, item));
      if (link.blocked) throw new Error(link.reason);
      if (link.previousId) dependencies.set(id, link.previousId);
    }
    let lastStart = 0;
    const skipped = await runShotBatch(cardIds, dependencies, () => current() && !authorization.storagePause, async id => {
      lastStart = Date.now();
      try {
        const result = await generateImage(id, authorization);
        if (!result) return false;
        await delay(0);
        return current() && runRef.current.cards.some(card => card.id === id && hasValidatedImage(card) && card.imageReferenceState !== "stale");
      } catch (error) {
        if (!current()) return false;
        const message = error instanceof Error ? error.message : "故事板生成失败";
        const card = runRef.current.cards.find(item => item.id === id);
        if (card && (card.imageStatus === "queued" || card.imageStatus === "running")) {
          patchCard(id, { imageStatus: "failed", imageValidatedAt: undefined, imageError: message });
        }
        setNotice(`分段${card?.order || ""}生图失败：${message}`);
        return false;
      }
    }, () => delay(Math.max(0, IMAGE_SUBMIT_INTERVAL_MS - (Date.now() - lastStart))));
    if (!current()) return;
    if (authorization.storagePause) throw new Error(authorization.storagePause);
    for (const id of skipped) {
      patchCard(id, { imageError: "上一段尚未成功，本段未提交。可修复上段或选择独立构图。" });
    }
    return { skipped };
  }, [generateImage, patchCard, referenceLimit]);

  const runVideoBatch = useCallback(async (cardIds: string[], authorization: StoryboardBatchAuthorization) => {
    const queue = new StoryboardVideoBatch();
    authorization.videoQueue = queue;
    setUnsentVideos(cardIds.length);
    const requests: Array<Promise<string | null>> = [];
    for (let index = 0; index < cardIds.length; index += 1) {
      if (queue.pauseReason || !scopeMountedRef.current || batchAuthorizationRef.current !== authorization || runRef.current.id !== authorization.runId) break;
      requests.push(prepareAndGenerateVideo(cardIds[index], authorization));
      if (index < cardIds.length - 1) await queue.wait(VIDEO_SUBMIT_INTERVAL_MS);
    }
    // Stopping dispatch never aborts an in-flight order. Its own poller retains ownership.
    await Promise.race([Promise.all(requests), queue.stopped]);
    return queue;
  }, [prepareAndGenerateVideo]);

  const buildBatchAuthorization = useCallback((kind: "images" | "videos", cardIds: string[]): StoryboardBatchAuthorization | null => {
    const model = kind === "images" ? activeImageModel : activeVideoModel;
    const tokenBilling = kind === "videos" ? resolveVideoTokenBillingConsent(activeVideoModel, tokenChargeConsentRef.current) : undefined;
    if (kind === "videos" && activeVideoModel?.billingUnit === "token" && !tokenBilling) return null;
    const price = kind === "images"
      ? storyboardImagePrice(activeImageModel, activeImageResolution)
      : tokenBilling?.maxChargeYuan ?? effectiveVideoCharge(activeVideoModel, activeVideoResolution, activeVideoDuration);
    if (!model || !Number.isFinite(price) || price < 0) return null;
    const clips = new Map<string, ClipQuote>();
    if (kind === "videos") {
      const current = runRef.current;
      for (const id of cardIds) {
        const item = current.cards.find(c => c.id === id);
        if (!item) return null;
        const { duration, mismatch } = storyboardClipTiming(current, item, activeVideoModel);
        const amount = tokenBilling?.maxChargeYuan ?? effectiveVideoCharge(activeVideoModel, activeVideoResolution, duration);
        if (!Number.isFinite(amount) || amount < 0) return null;
        clips.set(id, { duration, price: amount, mismatch });
      }
    }
    return {
      clips,
      kind,
      runId: runRef.current.id,
      settings: batchSettings(runRef.current, kind),
      referenceUnitPrice: kind === "images" ? activeImageModel?.referenceImageUnitPrice ?? 0 : 0,
      price,
      ...(tokenBilling ? { tokenBilling } : {}),
      inputs: new Map(cardIds.map((cardId) => {
        const card = runRef.current.cards.find((item) => item.id === cardId);
        return [cardId, card ? batchCardInput(card, kind) : ""];
      })),
      started: new Set(),
    };
  }, [activeImageModel, activeImageResolution, activeVideoDuration, activeVideoModel, activeVideoResolution]);

  const ordinaryBatchImages = useCallback(async (scope?: HistoryQuote) => {
    if (batchMode || batchAuthorizationRef.current || initialReferenceAdoptionRef.current) return;
    const workspaceGeneration = workspaceGenerationRef.current;
    if (!await ensureInitialReferencesAdopted()) return;
    if (workspaceGeneration !== workspaceGenerationRef.current) return;
    if (batchAuthorizationRef.current || initialReferenceAdoptionRef.current || visualAssetMutationRef.current || navigationRef.current) return;
    const current = runRef.current;
    const cardsNeedingGeneration = current.cards.filter((card) => !card.removedFromEditor && !card.imageRetryBlocked && (!scope || scope.ids.includes(card.id)) && hasHistoryContent(card) && !isCompletedInlineImageReceipt(card) && !card.imageRecoveryReady && (card.imageStatus === "idle" || card.imageStatus === "failed"));
    const invalid = cardsNeedingGeneration.filter((card) => !card.imagePrompt.trim());
    if (invalid.length) return setNotice(`还有${invalid.length}张分段卡没有粘贴生图 Prompt`);
    if (cardsNeedingGeneration.length > 0 && (activeImageSelectionIssue || activeImageRatioIssue)) {
      return setNotice(activeImageRatioIssue || publicModelSelectionNotice(activeImageSelectionIssue, "生图模型"));
    }
    const incompatibleReferences = cardsNeedingGeneration.filter(card => plannedImageReferences(current, card) > referenceLimit);
    if (incompatibleReferences.length) return setNotice("还有卡片的参考图超过当前模型上限，请替换或清除后再批量生成");
    if (scope && (!sameHistoryTargets(scope.ids, cardsNeedingGeneration) || cardsNeedingGeneration.some(c => c.imageRetryBlocked || c.imageUrl))) return setNotice("分镜状态已变化，请重新确认。");
    const blockedCount = current.cards.filter((card) => (!scope || scope.ids.includes(card.id)) && card.imageRetryBlocked && imageAttemptNeedsResolution(card)).length;
    if (blockedCount && !cardsNeedingGeneration.length) return setNotice(`有 ${blockedCount} 张图片等待核对，未重复提交`);
    const cardIds = cardsNeedingGeneration.filter(card => !card.imageRetryBlocked).map(card => card.id);
    const activeCount = current.cards.filter((card) => card.imageStatus === "queued" || card.imageStatus === "running").length;
    if (!cardIds.length && activeCount) return setNotice(`还有${activeCount}张故事板正在生成，请等待当前任务完成`);
    if (!cardIds.length) return setNotice("所有故事板图片已经完成");
    for (const id of cardIds) {
      const item = current.cards.find(c => c.id === id)!;
      const count = plannedImageReferences(current, item);
      const castIssue = plannedCastIssue(current, item, imageCapabilities.maxCharacterReferences);
      if (castIssue) return setNotice(`分段 ${item.order} · ${castIssue}`);
      const link = planShot(current, id, referenceLimit, count);
      const minimum = Math.max(activeImageModel?.requiresImage ? 1 : 0, activeImageModel?.minReferenceImages || 0);
      if (count + Number(Boolean(link.previousId)) < minimum) return setNotice(`分段 ${item.order} 至少需要 ${minimum} 张参考图`);
      if (link.blocked) return setNotice(link.reason);
      if (link.previousId && !cardIds.includes(link.previousId) && !current.cards.some(card =>
        card.id === link.previousId && hasValidatedImage(card) && card.imageRecordId && card.imageReferenceState !== "stale")) {
        return setNotice("请先完成待衔接的上一段，或选择独立构图。");
      }
    }
    const authorization = buildBatchAuthorization("images", cardIds);
    if (!authorization) return setNotice("生图报价尚未确认，本次未提交");
    if (scope && scope.fingerprint !== historyAuthorizationKey(authorization)) return setNotice("分镜输入或价格已变化，请重新确认。");
    batchAuthorizationRef.current = authorization;
    setBatchMode("images");
    setNotice(`批量生图已开始，共 ${cardIds.length} 段。`);
    try {
      const outcome = await runImageBatch(cardIds, authorization);
      if (!outcome) {
        if (workspaceGeneration === workspaceGenerationRef.current) setNotice("编排或项目已变化，已停止后续生图。");
        return;
      }
      if (outcome.skipped?.length) {
        if (workspaceGeneration === workspaceGenerationRef.current) setNotice(`有 ${outcome.skipped.length} 段因前序分镜未成功而跳过，未提交这些分段。`);
        return;
      }
      // A handler may return null while the original job is still being recovered.
      if (workspaceGeneration === workspaceGenerationRef.current) {
        setImageBatchOutcome({ workspaceGeneration, runId: authorization.runId, owner: userId + "\0" + token, cardIds });
      }
    } catch (error) {
      if (workspaceGeneration === workspaceGenerationRef.current) setNotice(error instanceof Error ? `批量生图异常：${error.message}` : "批量生图异常中断");
    } finally {
      if (batchAuthorizationRef.current === authorization) { batchAuthorizationRef.current = null; setBatchMode(""); }
    }
  }, [ensureInitialReferencesAdopted, activeImageSelectionIssue, activeImageRatioIssue, batchMode, buildBatchAuthorization, activeImageModel, imageCapabilities.maxCharacterReferences, referenceLimit, runImageBatch, token, userId]);

  useEffect(() => {
    if (!imageBatchOutcome) return;
    if (!historyPage && view === "workbench" && scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageBatchOutcome.workspaceGeneration === workspaceGenerationRef.current
      && imageBatchOutcome.owner === imageDownloadOwnerRef.current && imageBatchOutcome.runId === run.id) {
      setNotice(summarizeImageBatchOutcome(run.cards, imageBatchOutcome.cardIds));
    }
    setImageBatchOutcome(null);
  }, [historyPage, imageBatchOutcome, run.id, run.cards, view]);

  // This authorization exists only in memory: refresh never resumes paid dispatches.
  const chainDelivered = (card: WorkbenchCard | undefined) => Boolean(card && card.imageStatus === "done" && hasValidatedImage(card)
    && card.imageReferenceState !== "stale" && card.imageRecordId && !card.imageRecoveryReady && !card.imageRetryBlocked
    && (resolveStoryboardExecutionMode(runRef.current) !== "chained" || storyboardProductionImageInputMatch(runRef.current, card).matches));
  const chainSaveAndReadback = async (cardId: string): Promise<boolean> => {
    const originalRun = runRef.current, original = originalRun.cards.find(item => item.id === cardId);
    const owner = imageDownloadOwnerRef.current, plan = storyboardChainPlanFingerprint(originalRun);
    const snapshot = storyboardChainFingerprint(original?.imageRequestSnapshot ?? null), confirmation = storyboardChainFingerprint(original?.chainAnchorConfirmation ?? null);
    // Compare the restored request to the document actually sent to storage.
    // The live request also contains transient inputs, such as presetReferences.
    const matchesSavedRequest = (saved: WorkbenchCard | undefined, sent: WorkbenchRun) => {
      const expected = sent.cards.find(item => item.id === cardId);
      return Boolean(saved && expected && saved.imageClientRequestId === expected.imageClientRequestId
        && saved.imageClientRequestFingerprint === expected.imageClientRequestFingerprint
        && storyboardChainFingerprint(saved.imageRequestSnapshot ?? null) === storyboardChainFingerprint(expected.imageRequestSnapshot ?? null));
    };
    const current = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current && imageDownloadOwnerRef.current === owner
      && runRef.current.id === originalRun.id && storyboardChainPlanFingerprint(runRef.current) === plan
      && runRef.current.cards.some(item => item.id === cardId && item.imageRecordId === original?.imageRecordId
        && storyboardChainFingerprint(item.imageRequestSnapshot ?? null) === snapshot && storyboardChainFingerprint(item.chainAnchorConfirmation ?? null) === confirmation && chainDelivered(item));
    const assertCurrent = () => { if (!current()) throw new Error("账号、项目或原分镜已改变，串联保存已停止。"); };
    if (!chainDelivered(original)) throw new Error("分镜图尚未真实交付，串联停止；请查询原任务。");
    assertCurrent();
    if (original && (!original.imageAssetId || !original.imageStorageKey)) {
      const sent = createStoryboardPersistenceSnapshot(runRef.current);
      if (!await saveStoryboardProject(sent, true)) throw new Error("分镜记录保存未确认，本次未导出。");
      assertCurrent();
      const originalReadback = normalizeRun(await cloud.restore(originalRun.id)); assertCurrent();
      const savedOriginal = originalReadback?.cards.find(item => item.id === cardId);
      if (!originalReadback || originalReadback.id !== originalRun.id || storyboardChainPlanFingerprint(originalReadback) !== plan || savedOriginal?.imageRecordId !== original.imageRecordId
        || !isStoryboardChainHydratedReadback(savedOriginal, false) || !matchesSavedRequest(savedOriginal, sent)) throw new Error("原分镜记录回读未确认，本次未导出。");
      if (boardExportLocksRef.current.has(cardId)) throw new Error("本段原图正在保存，请等待完成。");
      boardExportLocksRef.current.add(cardId); setExportingBoardIds(new Set(boardExportLocksRef.current));
      try {
        const owned = await saveStoryboardBoardOriginal({ userId, runId:originalRun.id, cardId, recordId:original.imageRecordId!,
          url:original.imageRef ? generatedImagePreviewUrl(original.imageRef) : original.imageUrl!, width:original.imageWidth || 0, height:original.imageHeight || 0, token,
          chainOriginal:{projectId:originalRun.id,cardId,recordId:original.imageRecordId!},
          cache:boardExportCacheRef.current, stillCurrent:current,
          readOriginal:async () => {
            assertCurrent();
            if (original.imageUrl?.startsWith("blob:")) return readStoryboardBoardBlob(originalBoardBlobsRef.current, original.imageUrl,
              {owner,runId:originalRun.id,cardId,recordId:original.imageRecordId!});
            if (!original.imageRef && original.imageAssetId && original.imageStorageKey) {
              const savedOwned = await readOwnedStoryboardImage({assetId:original.imageAssetId,storageKey:original.imageStorageKey}, original.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(originalRun)); assertCurrent();
              const ownedResponse = await fetch(savedOwned.url, {cache:"no-store"}); assertCurrent();
              if (!ownedResponse.ok) throw new Error("已保存原图暂不可读取。");
              const ownedBlob = await ownedResponse.blob(); assertCurrent();
              return {bytes:new Uint8Array(await ownedBlob.arrayBuffer()),mime:ownedBlob.type.split(";",1)[0]};
            }
            const recordRef = GeneratedImageReferenceSchema.parse(original.imageRef || { schema:"generated_image_ref.v1", recordId:original.imageRecordId });
            const response = await fetch(generatedImagePreviewUrl(recordRef), { headers:{ Authorization:`Bearer ${token}` }, cache:"no-store" });
            assertCurrent();
            if (!response.ok) throw new Error("原分镜记录的完整图片暂不可读取，串联已停止。");
            const blob = await response.blob(); assertCurrent();
            return { bytes:new Uint8Array(await blob.arrayBuffer()), mime:blob.type.split(";",1)[0] };
          },
          readOwned:async reference => readOwnedStoryboardImage(reference, original.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(originalRun)) });
        assertCurrent();
        const latest = runRef.current;
        const next = { ...latest, updatedAt:Date.now(), cards:latest.cards.map(item => item.id === cardId ? { ...item,
          imageAssetId:owned.assetId, imageStorageKey:owned.storageKey, imageUrl:owned.url, imageWidth:owned.width, imageHeight:owned.height,
          imageRef:undefined, imageDeliveryMode:undefined, imageValidatedAt:Date.now() } : item) };
        runRef.current = next; setRun(next);
      } finally { boardExportLocksRef.current.delete(cardId); setExportingBoardIds(new Set(boardExportLocksRef.current)); }
    }
    assertCurrent();
    const card = runRef.current.cards.find(item => item.id === cardId)!;
    if (!card.imageAssetId || !card.imageStorageKey) throw new Error("分镜图持久保存未确认，串联已停止。");
    await readOwnedStoryboardImage({ assetId: card.imageAssetId, storageKey: card.imageStorageKey }, card.imageRequestSnapshot?.aspectRatio || effectiveImageRatio(originalRun));
    assertCurrent();
    const sent = createStoryboardPersistenceSnapshot(runRef.current);
    if (!await saveStoryboardProject(sent, true)) throw new Error("项目保存失败，串联已停止。");
    assertCurrent();
    const restored = normalizeRun(await cloud.restore(originalRun.id));
    assertCurrent();
    const saved = restored?.cards.find(item => item.id === cardId);
    if (!restored || restored.id !== originalRun.id || resolveStoryboardExecutionMode(restored) !== "chained" || storyboardChainPlanFingerprint(restored) !== plan
      || !saved || saved.imageStatus !== "done" || !isStoryboardChainHydratedReadback(saved, true) || !storyboardProductionImageInputMatch(restored, saved).matches || saved.imageRecordId !== card.imageRecordId || saved.imageAssetId !== card.imageAssetId || saved.imageStorageKey !== card.imageStorageKey
      || !matchesSavedRequest(saved, sent) || storyboardChainFingerprint(saved.chainAnchorConfirmation ?? null) !== confirmation) throw new Error("保存回读未确认，串联已停止。");
    return true;
  };
  const processChainedImages = async () => {
    const session = chainAuthorizationRef.current;
    if (!session || chainBusyRef.current) return;
    chainBusyRef.current = true; setChainStatus("running");
    const current = () => chainAuthorizationRef.current === session && scopeMountedRef.current && contextReadyRef.current && !navigationRef.current
      && imageDownloadOwnerRef.current === session.owner && storyboardChainPlanFingerprint(runRef.current) === session.fingerprint
      && storyboardImagePrice(imageModelsRef.current.find(model => model.id === runRef.current.imageModelId), effectiveImageResolution(imageModelsRef.current.find(model => model.id === runRef.current.imageModelId), runRef.current.imageResolution)) === session.price;
    try {
      const outcome = await runStoryboardChainQueue({ current, cardIds: [...runRef.current.cards].sort((a,b) => a.order-b.order).map(card => card.id),
        delivered: id => chainDelivered(runRef.current.cards.find(card => card.id === id)),
        anchorConfirmed: () => { try { const cards = runRef.current.cards; if (cards.length < 2) return Boolean(cards[0]?.chainAnchorConfirmation); storyboardChainContext(runRef.current, cards[1].id, imageCapabilities.maxReferenceImages); return true; } catch { return false; } },
        saveAndReadback: chainSaveAndReadback,
        generate: async id => {
          const card = runRef.current.cards.find(item => item.id === id);
          if (!card || card.imageRecoveryReady || card.imageRetryBlocked || ["queued", "running"].includes(card.imageStatus) || card.imageClientRequestId && card.imageStatus !== "done") throw new Error("存在原任务待核验；串联不会重复提交，请先查询原任务。");
          const authorization = buildBatchAuthorization("images", [id]);
          if (!authorization || (authorization.price !== session.price || authorization.referenceUnitPrice !== session.referenceUnitPrice)) throw new Error("报价已改变，串联已停止。");
          authorization.isCurrent = current; batchAuthorizationRef.current = authorization; setBatchMode("images");
          try {
            await generateImage(id, authorization); await delay(0);
            if (authorization.storagePause) throw new Error(authorization.storagePause);
            const original = runRef.current.cards.find(item => item.id === id);
            const requestId = original?.imageClientRequestId, requestFingerprint = original?.imageClientRequestFingerprint;
            const frozen = storyboardChainFingerprint(original?.imageRequestSnapshot ?? null);
            // Infrastructure may finish an already accepted task through status/delivery recovery.
            // Release dispatch ownership so that recovery can use the exact original key.
            if (batchAuthorizationRef.current === authorization) batchAuthorizationRef.current = null;
            while (current()) {
              const latest = runRef.current.cards.find(item => item.id === id);
              if (!latest || latest.imageClientRequestId !== requestId || latest.imageClientRequestFingerprint !== requestFingerprint || storyboardChainFingerprint(latest.imageRequestSnapshot ?? null) !== frozen) return false;
              if (chainDelivered(latest)) return true;
              if (!latest.imageRecoveryReady && !["running", "queued"].includes(latest.imageStatus)
                && !(latest.imageStatus === "done" && latest.imageUrl && !latest.imageValidatedAt && !latest.imageError)) return false;
              await delay(500);
            }
            return false;
          } finally { if (batchAuthorizationRef.current === authorization) batchAuthorizationRef.current = null; setBatchMode(""); }
        } });
      if (chainAuthorizationRef.current !== session) return;
      setChainStatus(outcome === "completed" ? "done" : outcome === "waiting" ? "waiting" : "stopped");
      setNotice(outcome === "waiting" ? "首段已保存，请查看图片并点击“确认并用于后续分镜”。" : outcome === "completed" ? "串联分镜图已逐段完成并保存。" : "串联已停止，请核对当前原任务；不会自动重试。");
      if (outcome !== "waiting") chainAuthorizationRef.current = null;
    } catch (error) {
      if (chainAuthorizationRef.current === session) {
        chainAuthorizationRef.current = null;
        if (imageDownloadOwnerRef.current === session.owner && runRef.current.id === session.runId) { setChainStatus("stopped"); setNotice(error instanceof Error ? error.message : "串联已停止。"); }
      }
    }
    finally { chainBusyRef.current = false; }
  };
  const startChainedImagesImpl = async () => {
    if (chainBusyRef.current || batchAuthorizationRef.current || visualAssetMutationRef.current || navigationRef.current) return;
    if (imageCapabilities.maxReferenceImages < 1) { setNotice("当前模型不支持参考图，无法开始串联；本次未提交任何生成。"); return; }
    if (activeImageSelectionIssue || activeImageRatioIssue) { setNotice(activeImageRatioIssue || publicModelSelectionNotice(activeImageSelectionIssue, "生图模型")); return; }
    if (runRef.current.cards.some(card => storyboardChainManualReferences(card).length)) { setNotice("项目保留了手动参考图，请先在对应分镜处理参考图后再使用串联；现有参考图与角色资产未更改，本次未提交。"); return; }
    if (runRef.current.cards.some(card => !card.imagePrompt.trim())) { setNotice("请补齐每段生图提示词。"); return; }
    if (runRef.current.cards.some(card => card.imageRecoveryReady || card.imageRetryBlocked || ["queued", "running"].includes(card.imageStatus))) { setNotice("原任务尚未确认，请先查询原任务；本次未提交。"); return; }
    const price = storyboardImagePrice(activeImageModel, activeImageResolution);
    if (!Number.isFinite(price) || price < 0) { setNotice("生图报价尚未确认，本次未提交。"); return; }
    const before = runRef.current, owner = imageDownloadOwnerRef.current;
    const effective = { ...before, imageResolution: activeImageResolution, imageRatio: activeImageRatio, updatedAt: Date.now() };
    const expectedPlan = storyboardChainPlanFingerprint(effective);
    const sameScope = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current && imageDownloadOwnerRef.current === owner
      && runRef.current.id === before.id && storyboardChainPlanFingerprint(runRef.current) === expectedPlan;
    if (before.imageResolution !== effective.imageResolution || before.imageRatio !== effective.imageRatio) { runRef.current = effective; setRun(effective); await delay(0); }
    if (!sameScope()) return;
    if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) { if (sameScope()) setNotice("串联参数保存失败，本次未提交。"); return; }
    if (!sameScope()) return;
    const saved = normalizeRun(await cloud.restore(before.id));
    if (!sameScope()) return;
    if (!saved || storyboardChainPlanFingerprint(saved) !== expectedPlan) { setNotice("串联参数回读未确认，本次未提交。"); return; }
    chainAuthorizationRef.current = { runId: runRef.current.id, fingerprint: storyboardChainPlanFingerprint(runRef.current), owner: userId + "\0" + token, price, referenceUnitPrice: activeImageModel?.referenceImageUnitPrice ?? 0 };
    await processChainedImages();
  };
  const startChainedImages = async () => {
    if (chainStartBusyRef.current || chainAnchorSavingRef.current) return;
    chainStartBusyRef.current = true;
    const owner = imageDownloadOwnerRef.current, runId = runRef.current.id;
    try { await startChainedImagesImpl(); }
    catch (error) { if (scopeMountedRef.current && imageDownloadOwnerRef.current === owner && runRef.current.id === runId) { chainAuthorizationRef.current = null; setChainStatus("stopped"); setNotice(error instanceof Error ? error.message : "串联保存未确认，本次未继续。"); } }
    finally { chainStartBusyRef.current = false; }
  };
  const confirmChainAnchor = async () => {
    if (chainBusyRef.current || chainAnchorSavingRef.current || chainStartBusyRef.current) return;
    const before = runRef.current, first = [...before.cards].sort((a,b) => a.order-b.order)[0];
    const owner = imageDownloadOwnerRef.current, plan = storyboardChainPlanFingerprint(before);
    let writtenConfirmation: StoryboardChainAnchorConfirmation | undefined;
    const ownsAnchor = () => scopeMountedRef.current && contextReadyRef.current && !navigationRef.current && imageDownloadOwnerRef.current === owner
      && runRef.current.id === before.id && storyboardChainPlanFingerprint(runRef.current) === plan
      && runRef.current.cards.some(card => card.id === first?.id && card.imageRecordId === first?.imageRecordId && storyboardChainFingerprint(card.imageRequestSnapshot ?? null) === storyboardChainFingerprint(first?.imageRequestSnapshot ?? null));
    if (!chainDelivered(first) || !first.imageRecordId) { setNotice("首段尚未真实解码完成，无法确认。"); return; }
    chainAnchorSavingRef.current = true;
    try {
      if (!await chainSaveAndReadback(first.id) || !ownsAnchor()) return;
      const confirmation: StoryboardChainAnchorConfirmation = { schema: "storyboard_chain_anchor_confirmation.v1", recordId: first.imageRecordId,
        confirmedAt: Date.now(), inputFingerprint: storyboardChainInputFingerprint(before, first), chainRevision: before.chainRevision || 1 };
      if (!ownsAnchor()) return;
      writtenConfirmation = confirmation;
      const next = { ...runRef.current, updatedAt: Date.now(), cards: runRef.current.cards.map(card => card.id === first.id ? { ...card, chainAnchorConfirmation: confirmation } : card) };
      runRef.current = next; setRun(next);
      if (!await chainSaveAndReadback(first.id) || !ownsAnchor()) return;
      setNotice("首段已确认并保存，可用于后续分镜。");
      chainAnchorSavingRef.current = false;
      if (chainAuthorizationRef.current) await processChainedImages();
      else setChainStatus("idle");
    } catch (error) {
      if (ownsAnchor()) {
        chainAuthorizationRef.current = null;
        const latest = runRef.current;
        if (writtenConfirmation && latest.cards.some(card => card.id === first.id && storyboardChainFingerprint(card.chainAnchorConfirmation ?? null) === storyboardChainFingerprint(writtenConfirmation ?? null))) {
          const next = { ...latest, cards: latest.cards.map(card => card.id === first.id ? { ...card, chainAnchorConfirmation: undefined } : card) }; runRef.current = next; setRun(next);
        }
        setChainStatus("stopped"); setNotice(error instanceof Error ? error.message : "首段确认保存失败。");
      }
    }
    finally { chainAnchorSavingRef.current = false; }
  };
  // Invalidate only descendants that actually consumed a replaced frame.
  useEffect(() => {
    if (!run.cards.some(c => c.imageStatus === "done" && c.imageReferenceState !== "stale" &&
      !sourceStillCurrent(run, c.id, c.imageRequestSnapshot))) return;
    setRun(latest => {
      if (latest.id !== run.id) return latest;
      const next = { ...latest, cards: latest.cards.map(c => c.imageStatus === "done" &&
        !sourceStillCurrent(latest, c.id, c.imageRequestSnapshot) ? { ...c, imageReferenceState: "stale" as const } : c) };
      runRef.current = next;
      return next;
    });
  }, [run]);

  const batchImages = () => resolveStoryboardExecutionMode(runRef.current) === "chained" ? startChainedImages() : ordinaryBatchImages();
  useEffect(() => {
    chainAuthorizationRef.current = null; setChainStatus("idle");
    return () => { chainAuthorizationRef.current = null; };
  }, [userId, token, run.id]);
  const previousChainRunRef = useRef<WorkbenchRun | null>(null);
  useEffect(() => {
    const previous = previousChainRunRef.current; previousChainRunRef.current = run;
    if (!previous || previous.id !== run.id || resolveStoryboardExecutionMode(run) !== "chained") return;
    const changedPlan = storyboardChainPlanFingerprint(previous) !== storyboardChainPlanFingerprint(run) || JSON.stringify(previous.cards.map(storyboardChainManualReferences)) !== JSON.stringify(run.cards.map(storyboardChainManualReferences));
    let index = run.cards.findIndex((card, i) => previous.cards[i]?.id !== card.id || storyboardChainInputFingerprint(previous, previous.cards[i]) !== storyboardChainInputFingerprint(run, card)
      || Boolean(previous.cards[i]?.imageRecordId && previous.cards[i].imageRecordId !== card.imageRecordId));
    if (index < 0 && previous.cards.length !== run.cards.length) index = 0;
    if (index < 0) return;
    if (changedPlan || index === 0 && previous.cards[0]?.chainAnchorConfirmation) { chainAuthorizationRef.current = null; continuousAuthorizationRef.current = null; batchAuthorizationRef.current = null; setChainStatus("stopped"); }
    const cards = run.cards.map((card,i) => ({ ...card,
      ...(i === 0 && index === 0 ? { chainAnchorConfirmation: undefined } : {}),
      ...(i >= index && (i > index || changedPlan) && (card.imageUrl || card.imageRecordId) ? { imageReferenceState: "stale" as const } : {}) }));
    if (JSON.stringify(cards) === JSON.stringify(run.cards)) return;
    const next = { ...run, cards }; previousChainRunRef.current = next; runRef.current = next; setRun(next);
  }, [run]);

  const stopRemainingVideos = () => {
    const batch = batchAuthorizationRef.current;
    if (batch?.runId !== runRef.current.id || !batch.videoQueue || batch.videoQueue.pauseReason) return;
    batch.videoQueue.stop("已提交的分段继续按原单处理，未提交的分段可稍后重新选择。");
    setNotice("已停止后续提交，已发出的任务仍在追踪。");
  };

  const batchVideos = useCallback(async (scope?: HistoryQuote) => {
    if (batchMode || batchAuthorizationRef.current || videoBatchPreflightRef.current) return;
    const workspaceGeneration = workspaceGenerationRef.current;
    videoBatchPreflightRef.current = true;
    try {
      const paused = channelPauseMessage(channelPausesRef.current.get(runRef.current.videoModelId));
      if (paused) return setNotice(paused);
      if (!scope && batchVideoBlockedReason) return setNotice(batchVideoBlockedReason);
      const candidates = scope ? runRef.current.cards.filter(c => scope.ids.includes(c.id)) : run.cards;
      if (scope && (!sameHistoryTargets(scope.ids, candidates) || candidates.some(c => !needsStoryboardVideoSubmission(c)
        || storyboardCardVideoInputIssue(activeVideoModel, c, runRef.current) || (videoPromptRequired && !c.videoPrompt.trim()))))
        return setNotice("视频输入或状态已变化，请重新确认。");
      const blockedFailures = candidates.filter((card) => card.videoStatus === "failed" && card.videoRetryable !== true).length;
      if (blockedFailures && scope) return setNotice(`还有${blockedFailures}条失败视频的原任务或费用尚未确认，请先刷新历史状态`);
      const cardIds = (scope ? candidates.filter(card => !card.removedFromEditor && hasHistoryContent(card) && needsStoryboardVideoSubmission(card)) : pendingVideos).map(card => card.id);
      if (scope && cardIds.length !== candidates.length) return setNotice("分段已移出工作台，请刷新后重新确认。");
      const activeCount = run.cards.filter((card) => card.videoStatus === "queued" || card.videoStatus === "running").length;
      if (!cardIds.length && activeCount) return setNotice(`还有${activeCount}条视频正在生成，请等待当前任务完成`);
      if (!cardIds.length) return setNotice("所有视频已经完成");
      const authorization = buildBatchAuthorization("videos", cardIds);
      if (!authorization) return setNotice(activeVideoModel?.billingUnit === "token" ? "请明确填写每条视频最多自动扣款金额（正数，最多两位小数）" : "视频报价尚未确认，本次未提交");
      if (scope && scope.fingerprint !== historyAuthorizationKey(authorization)) return setNotice("视频输入或价格已变化，请重新确认。");
      if (authorization.tokenBilling) {
        const totalBudget = videoTokenBudgetTotal(authorization.tokenBilling.maxChargeYuan, cardIds.length);
        let balance = Number.NaN;
        try {
          const response = await fetch(`/api/credits?user_id=${encodeURIComponent(userId)}&include_transactions=0`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
          const wallet = await response.json();
          if (response.ok && typeof wallet.cashBalance === "number") balance = wallet.cashBalance;
        } catch { /* A missing wallet cannot authorize a batch budget. */ }
        if (workspaceGeneration !== workspaceGenerationRef.current) return;
        if (!Number.isFinite(balance)) return setNotice("现金余额暂未确认，Token 批量任务尚未提交，请稍后重试");
        if (!Number.isFinite(totalBudget) || totalBudget > balance) return setNotice(`本批 ${cardIds.length} 条视频需预留总额度 ¥${Number.isFinite(totalBudget) ? totalBudget.toFixed(2) : "待确认"}，请检查余额和每条额度；预留不是扣费`);
      }
      if (scope && (batchAuthorizationRef.current || navigationRef.current || !sameHistoryTargets(scope.ids,
        runRef.current.cards.filter(c => scope.ids.includes(c.id) && needsStoryboardVideoSubmission(c))))) return setNotice("任务状态已变化，请重新确认。");
      if (!scope) {
        const latest = runRef.current;
        if (batchAuthorizationRef.current || navigationRef.current || latest.id !== run.id || batchSettings(latest, "videos") !== authorization.settings
          || pendingVideos.some(card => {
            const item = latest.cards.find(candidate => candidate.id === card.id);
            return !item || item.removedFromEditor || item.order !== card.order || !needsStoryboardVideoSubmission(item)
              || batchCardInput(item, "videos") !== authorization.inputs.get(card.id);
          })) return setNotice("项目或任务状态已变化，请重新确认批量视频。");
        const clips = [...authorization.clips!.values()];
        const total = clips.reduce((sum, clip) => sum + videoChargeInMinorUnits(clip.price), 0);
        const uniform = clips.every(clip => clip.duration === clips[0].duration && clip.price === clips[0].price);
        const charges = authorization.tokenBilling ? "扣款上限" : "报价";
        const summary = [
          `${compactVideoModelName(activeVideoModel!)} · ${activeVideoResolution} · ${uniform ? clips[0].duration + " 秒" : "分段时长"}`,
          `仅提交分段 ${pendingVideos.map(c => c.order).join("、")}，共 ${cardIds.length} 条。`,
          uniform ? "每条" + charges + " ¥" + clips[0].price.toFixed(2) : pendingVideos.map(c => {
            const clip = authorization.clips!.get(c.id)!;
            return "分段 " + c.order + " · " + clip.duration + " 秒 · ¥" + clip.price.toFixed(2);
          }).join("\n"),
          "合计" + charges + " ¥" + (total / 100).toFixed(2) + "。",
          ...pendingVideos.flatMap(card => {
            const clip = authorization.clips!.get(card.id)!;
            return clip.mismatch ? ["分段 " + card.order + " 的 " + clip.mismatch + " 秒不受支持，将使用 " + clip.duration + " 秒。"] : [];
          }),
          skippedVideos.length ? `跳过分段 ${skippedVideos.map(c => c.order).join("、")}。分段 ${skippedVideos[0].order} · ${skippedVideos[0].issue}` : "",
          "已完成和处理中的视频不会重复生成。确认提交？",
        ].filter(Boolean).join("\n");
        if (!window.confirm(summary)) return;
      }
      batchAuthorizationRef.current = authorization;
      setBatchMode("videos");
      setNotice(`批量视频已开始，每10秒提交1个，共${cardIds.length}个`);
      try {
        const queue = await runVideoBatch(cardIds, authorization);
        // A null result is not a failure. Publish a summary request after all card
        // updates have been queued; the effect reads the committed React snapshot.
        if (workspaceGeneration === workspaceGenerationRef.current) {
          const skipped = cardIds.length - queue.dispatched.size;
          const pause = queue.pauseReason && skipped > 0
            ? `已暂停后续提交，${skipped} 段未发送。${queue.pauseReason}` : undefined;
          setVideoBatchOutcome({ workspaceGeneration, runId: authorization.runId, owner: userId + "\0" + token,
            cardIds: pause ? [...queue.dispatched] : cardIds, pause });
        }
      } catch (error) {
        if (workspaceGeneration === workspaceGenerationRef.current) setNotice(error instanceof Error ? `批量视频异常：${error.message}` : "批量视频异常中断");
      } finally {
        if (batchAuthorizationRef.current === authorization) { batchAuthorizationRef.current = null; setBatchMode(""); }
      }
    } finally {
      if (workspaceGeneration === workspaceGenerationRef.current) videoBatchPreflightRef.current = false;
    }
  }, [activeVideoDuration, activeVideoModel, activeVideoResolution, batchVideoBlockedReason, batchMode, buildBatchAuthorization, pendingVideos, skippedVideos, run, runVideoBatch, token, userId, videoPromptRequired]);

  useEffect(() => {
    if (!videoBatchOutcome) return;
    if (scopeMountedRef.current && videoBatchOutcome.workspaceGeneration === workspaceGenerationRef.current
      && videoBatchOutcome.owner === imageDownloadOwnerRef.current && videoBatchOutcome.runId === run.id) {
      const summary = summarizeVideoBatchOutcome(run.cards, videoBatchOutcome.cardIds);
      setNotice(videoBatchOutcome.pause ? `${videoBatchOutcome.pause} ${summary}` : summary);
    }
    setVideoBatchOutcome(null);
  }, [run.id, run.cards, videoBatchOutcome]);

  const pauseContinuousProduction = useCallback(() => {
    continuousAuthorizationRef.current = null;
    setContinuousStatus("paused");
    setContinuousMessage("连续制作已暂停。已提交的任务继续保留并查询；继续时重新确认剩余费用。");
  }, []);

  const processContinuousProduction = useCallback(async () => {
    const session = continuousAuthorizationRef.current;
    if (!session || continuousBusyRef.current) return;
    continuousBusyRef.current = true;
    const current = () => {
      const latest = runRef.current;
      const imageModel = imageModelsRef.current.find(model => model.id === latest.imageModelId);
      const videoModel = videoModelsRef.current.find(model => model.id === latest.videoModelId);
      const settings = readReferenceImageSettings(latest);
      const referenceModel = imageModelsRef.current.find(model => model.id === settings.modelId);
      const tokenBilling = resolveVideoTokenBillingConsent(videoModel, tokenChargeConsentRef.current);
      return continuousAuthorizationRef.current === session && scopeMountedRef.current && contextReadyRef.current
        && !navigationRef.current && imageDownloadOwnerRef.current === session.owner && latest.id === session.runId
        && storyboardProductionPlanFingerprint(latest) === session.planFingerprint
        && (!session.assetFingerprint || storyboardProductionAssetFingerprint(latest) === session.assetFingerprint)
        && (imageModel?.referenceImageUnitPrice ?? 0) === session.imageReferenceRate
        && (referenceModel?.referenceImageUnitPrice ?? 0) === session.assetReferenceRate
        && storyboardImagePrice(imageModel, effectiveImageResolution(imageModel, latest.imageResolution)) === session.imagePrice
        && (resolveStoryboardExecutionMode(latest) !== "reference" || storyboardImagePrice(referenceModel, effectiveImageResolution(referenceModel, settings.resolution)) === session.referencePrice)
        && [...session.clips].every(([id, clip]) => {
          const card = latest.cards.find(item => item.id === id);
          return card && storyboardClipTiming(latest, card, videoModel).duration === clip.duration
            && (tokenBilling?.maxChargeYuan ?? effectiveVideoCharge(videoModel, effectiveVideoResolution(videoModel, latest.videoResolution), clip.duration)) === clip.price;
        })
        && JSON.stringify(tokenBilling) === JSON.stringify(session.tokenBilling);
    };
    const assertCurrent = () => { if (!current()) throw new Error("账号、项目、提示词、模型、参考或报价已改变，请重新确认剩余制作费用。"); };
    try {
      const outcome = await runStoryboardProductionQueue({ current,
        cards: () => runRef.current.cards,
        onStage: stage => {
          session.stage = stage; setContinuousStatus("running");
          setContinuousMessage(stage === "references" ? "正在准备角色参考图；生成后请逐项查看并点击“使用这张”。" : stage === "images" ? "正在逐段制作分镜图，完成后继续制作视频。" : "分镜图已就绪，正在逐段制作视频。");
        },
        references: async () => {
          assertCurrent();
          const intake = runRef.current.directorIntake;
          if (intake?.phase === "assets") throw new Error("此为旧版仅角色交接，请使用完整计划后再连续制作。");
          if (resolveStoryboardExecutionMode(runRef.current) !== "reference") return true;
          if (intake?.phase === "planned") {
            const assets = runRef.current.visualAssetPlan?.assets.filter(asset => asset.role === "character" || asset.role === "pet") || [];
            if (!assets.length) throw new Error("完整参考计划至少需要一项人物或宠物的角色参考图位置。");
            const settings = readReferenceImageSettings(runRef.current);
            const referenceBatch: VisualAssetBatchAuthorization = { runId: session.runId, modelId: settings.modelId, resolution: referenceImageResolution,
              ratio: settings.ratio, price: session.referencePrice, referenceUnitPrice: session.assetReferenceRate, inputs: session.referenceInputs, started: new Set(), isCurrent: current };
            visualAssetBatchRef.current = referenceBatch;
            try {
              for (const asset of assets) {
                assertCurrent();
                const latest = runRef.current;
                const confirmed = pruneStoryboardDirectorAssetConfirmations(latest)?.confirmedAssets?.some(item => item.planId === asset.id);
                if (confirmed || hasDirectorSelectedImage(intake, asset)) continue;
                const draft = latest.visualAssetWorkspace?.drafts.find(item => item.planId === asset.id && item.role === asset.role);
                if (!draft?.prompt.trim()) throw new Error(`请补齐${asset.role === "character" ? "人物" : "宠物"}的参考图提示词。`);
                const candidate = latest.visualAssetWorkspace?.candidates.find(item => item.planId === asset.id && item.role === asset.role
                  && item.projectId === latest.id && item.assetId === `generated_${item.historyRecordId}` && item.storageKey === undefined
                  && storyboardDirectorCandidateMatchesDraft(item, draft, asset));
                if (candidate) continue;
                const encoded = session.referenceInputs.get(asset.id);
                if (!encoded) throw new Error("角色输入已改变，请重新确认本次制作。");
                const result = await generateVisualAsset(JSON.parse(encoded) as DrawerVisualAssetInput, referenceBatch);
                if (!result) throw new Error("角色生成结果未确认，连续制作已停止。请在角色区查询原请求，不会自动重试。");
              }
            } finally { if (visualAssetBatchRef.current === referenceBatch) visualAssetBatchRef.current = null; setVisualAssetGenerating(false); }
            assertCurrent();
            try { collectStoryboardDirectorReferenceBindings(runRef.current, intake.input, "workbench"); }
            catch { setReferenceDisplayMode("reference"); return false; }
          } else if (!await ensureInitialReferencesAdopted()) throw new Error("请先确认当前参考，再继续连续制作。");
          assertCurrent();
          session.assetFingerprint = storyboardProductionAssetFingerprint(runRef.current);
          const urls = await resolveVisualAssetUrls(runRef.current.visualAssetPlan);
          assertCurrent();
          if (runRef.current.visualAssetPlan?.mode === "selected" && runRef.current.visualAssetPlan.assets.some(asset =>
            (asset.role === "character" || asset.role === "pet") && !urls.some(item => item.assetId === asset.source?.assetId))) throw new Error("角色图片暂不可读取，请确认原结果后继续。");
          if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("角色确认尚未保存，请稍后继续。");
          assertCurrent(); return true;
        },
        image: async cardId => {
          assertCurrent();
          const authorization = buildBatchAuthorization("images", [cardId]);
          if (!authorization || authorization.price !== session.imagePrice) throw new Error("分镜图报价已改变，本段未提交。");
          authorization.isCurrent = current; batchAuthorizationRef.current = authorization; setBatchMode("images");
          try {
            await generateImage(cardId, authorization); await delay(0); assertCurrent();
            if (authorization.storagePause) throw new Error(authorization.storagePause);
            const card = runRef.current.cards.find(item => item.id === cardId);
            if (!card || !hasValidatedImage(card)) throw new Error("分镜图结果未确认，连续制作已停止。请在对应段落查询原任务，不会自动重试。");
            if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("分镜图已完成，但结果保存尚未确认；请读取原任务后继续，不会自动重试。");
            assertCurrent();
            return true;
          } finally { if (batchAuthorizationRef.current === authorization) batchAuthorizationRef.current = null; setBatchMode(""); }
        },
        video: async cardId => {
          assertCurrent();
          const card = runRef.current.cards.find(item => item.id === cardId);
          if (!card || !hasValidatedImage(card) || !storyboardProductionImageInputMatch(runRef.current, card).matches) throw new Error("分镜图与当前输入不一致，请先核对并重新生成对应分镜图。");
          if (needsStoryboardBoardExport(card) && !await saveBoardForVideo(cardId, true)) throw new Error("分镜原图保存未确认，本次未提交视频。");
          assertCurrent();
          const authorization = buildBatchAuthorization("videos", [cardId]);
          const clip = authorization?.clips?.get(cardId), expected = session.clips.get(cardId);
          if (!authorization || !clip || !expected || clip.price !== expected.price || clip.duration !== expected.duration) throw new Error("视频报价或额度已改变，本段未提交。");
          authorization.isCurrent = current; batchAuthorizationRef.current = authorization; setBatchMode("videos");
          try {
            await generateVideo(cardId, authorization); await delay(0); assertCurrent();
            const latest = runRef.current.cards.find(item => item.id === cardId);
            if (latest?.videoStatus !== "done" || !latest.videoUrl) throw new Error("视频结果未确认，连续制作已停止。请查询原任务，不会自动重试。");
            if (!await saveStoryboardProject(createStoryboardPersistenceSnapshot(runRef.current), true)) throw new Error("视频已完成，但结果保存尚未确认；请读取原任务后继续，不会自动重试。");
            assertCurrent();
            return true;
          } finally { if (batchAuthorizationRef.current === authorization) batchAuthorizationRef.current = null; setBatchMode(""); }
        },
      });
      if (continuousAuthorizationRef.current !== session) return;
      if (outcome === "waiting") {
        setContinuousStatus("waiting"); setContinuousMessage("请查看每张角色参考图并分别点击“使用这张”。全部确认保存后会在本页继续分镜图和视频；可随时暂停。");
      } else {
        continuousAuthorizationRef.current = null; setContinuousStatus(outcome === "completed" ? "done" : "stopped");
        setContinuousMessage(outcome === "completed" ? "本项目的分镜图与视频已完成。" : "制作已停止，请核对当前段落或重新确认剩余费用。");
      }
    } catch (error) {
      if (continuousAuthorizationRef.current === session) {
        continuousAuthorizationRef.current = null; setContinuousStatus("stopped");
        setContinuousMessage(error instanceof Error ? error.message : "连续制作已停止，请核对原任务后继续。");
      }
    } finally { continuousBusyRef.current = false; }
  }, [buildBatchAuthorization, ensureInitialReferencesAdopted, generateImage, generateVideo, generateVisualAsset,
    readReferenceImageSettings, referenceImageResolution, resolveVisualAssetUrls, saveBoardForVideo, saveStoryboardProject]);

  const startContinuousProduction = useCallback(async () => {
    const paused = channelPauseMessage(channelPausesRef.current.get(runRef.current.videoModelId));
    if (paused) { setContinuousMessage(paused); return; }
    if (resolveStoryboardExecutionMode(runRef.current) === "chained") { setNotice("串联模式请使用批量生图，确认首段后逐段完成，再制作视频。"); return; }
    if (continuousBusyRef.current || continuousAuthorizationRef.current || batchAuthorizationRef.current || visualAssetGenerationRef.current || visualAssetMutationRef.current
      || navigationRef.current || !contextReadyRef.current || !token || !userId || runRef.current.directorIntake?.phase === "assets" || runRef.current.draftImportNotice) return;
    const current = runRef.current;
    if (!activeVideoModel || !isStoryboardImageWorkflow(activeVideoModel)) { setContinuousMessage("连续制作需要支持单张分镜图的视频模型；请先选择兼容模型。"); return; }
    const incompatible = current.cards.find(card => card.videoStatus !== "done" && !card.removedFromEditor
      && card.directorExecution && card.videoPrompt === card.directorExecution.sourceVideoPrompt
      && storyboardClipTiming(current, card, activeVideoModel).duration !== card.directorExecution.targetDurationSeconds);
    if (incompatible) { setContinuousMessage("分段 " + incompatible.order + " 的导演时间线与当前时长不匹配，请先调整时长或更换模型。"); return; }
    const blocker = storyboardAutomaticVideoProductionBlocker(current);
    if (blocker) { setContinuousStatus("stopped"); setContinuousMessage(blocker); return; }
    if (pendingAssetAttempts.length || referenceUploadPending.length) { setContinuousMessage("角色原请求或上传仍待核验，请先处理原任务。"); return; }
    if (activeImageSelectionIssue || activeImageRatioIssue || activeVideoSelectionIssue) {
      setContinuousMessage(activeImageRatioIssue || publicModelSelectionNotice(activeImageSelectionIssue || activeVideoSelectionIssue, activeImageSelectionIssue ? "生图模型" : "视频模型"));
      return;
    }
    const referenceInputs = new Map<string, string>();
    let referenceCount = 0;
    try {
      if (resolveStoryboardExecutionMode(current) === "reference" && current.directorIntake?.phase === "planned") for (const draft of current.visualAssetWorkspace?.drafts || []) {
        if (draft.role !== "character" && draft.role !== "pet") continue;
        const selected = current.visualAssetPlan?.assets.find(asset => asset.id === draft.planId);
        if (hasDirectorSelectedImage(current.directorIntake, selected)) continue;
        const input = storyboardFirstThreeViewInput({ planId: draft.planId, role: draft.role, name: draft.name, prompt: draft.prompt, tags: draft.tagsText.split(/[，,]/u).map(value => value.trim()).filter(Boolean), customCategory: draft.customCategory });
        referenceInputs.set(draft.planId, JSON.stringify(input));
        const candidate = current.visualAssetWorkspace?.candidates.find(item => item.planId === draft.planId && item.projectId === current.id
          && item.role === draft.role && item.assetId === `generated_${item.historyRecordId}` && item.storageKey === undefined
          && storyboardDirectorCandidateMatchesDraft(item, draft, current.visualAssetPlan!.assets.find(asset => asset.id === draft.planId)!));
        if (!candidate && !pruneStoryboardDirectorAssetConfirmations(current)?.confirmedAssets?.some(item => item.planId === draft.planId)) referenceCount++;
      }
      if (referenceCount && visualAssetGenerationIssue) throw new Error(visualAssetGenerationIssue);
      const tokenBilling = resolveVideoTokenBillingConsent(activeVideoModel, tokenChargeConsentRef.current);
      if (activeVideoModel?.billingUnit === "token" && !tokenBilling) throw new Error("请明确填写每条视频最多自动扣款金额，再确认总费用。");
      const referencePrice = resolveStoryboardExecutionMode(current) === "reference" ? storyboardImagePrice(referenceImageModel, referenceImageResolution) : 0;
      const imagePrice = storyboardImagePrice(activeImageModel, activeImageResolution);
      const images = current.cards.filter(card => card.imageStatus !== "done").length;
      const videoIds = current.cards.filter(card => card.videoStatus !== "done").map(card => card.id);
      const clips = buildBatchAuthorization("videos", videoIds)?.clips;
      if (!clips) throw new Error("视频报价尚未确认，请先检查时长与单价。");
      const videos = clips.size;
      const videoTotal = [...clips.values()].reduce((sum, clip) => sum + videoChargeInMinorUnits(clip.price), 0) / 100;
      storyboardProductionQuote({ references: referenceCount, images, videos: videos ? 1 : 0, referencePrice, imagePrice, videoPrice: videoTotal });
      if (!referenceCount && !images && !videos) { setContinuousStatus("done"); setContinuousMessage("本项目的分镜图与视频已完成。"); return; }
      if (runRef.current !== current) throw new Error("项目已变化，请重新确认本次制作。");
      continuousAuthorizationRef.current = { owner: userId + "\0" + token, runId: current.id, planFingerprint: storyboardProductionPlanFingerprint(current),
        referencePrice, imagePrice, imageReferenceRate: activeImageModel?.referenceImageUnitPrice ?? 0, assetReferenceRate: referenceImageModel?.referenceImageUnitPrice ?? 0, clips, tokenBilling, referenceInputs, stage: "references" };
      setContinuousStatus("running"); void processContinuousProduction();
    } catch (error) { setContinuousStatus("stopped"); setContinuousMessage(error instanceof Error ? error.message : "制作报价未确认，本次未提交。"); }
  }, [activeImageModel, activeImageRatioIssue, activeImageResolution, activeImageSelectionIssue, activeVideoDuration, activeVideoModel, activeVideoResolution,
    activeVideoSelectionIssue, buildBatchAuthorization, pendingAssetAttempts.length, processContinuousProduction, referenceImageModel, referenceImageResolution, referenceUploadPending.length, token, userId, visualAssetGenerationIssue]);

  useEffect(() => {
    const session = continuousAuthorizationRef.current;
    if (!session) return;
    if (run.id !== session.runId || imageDownloadOwnerRef.current !== session.owner || storyboardProductionPlanFingerprint(run) !== session.planFingerprint
      || session.assetFingerprint && storyboardProductionAssetFingerprint(run) !== session.assetFingerprint) { pauseContinuousProduction(); return; }
    if (continuousStatus !== "waiting" || visualAssetSaving || visualAssetGenerating || continuousBusyRef.current || !run.directorIntake) return;
    if (resolveStoryboardExecutionMode(run) === "reference") {
      try { collectStoryboardDirectorReferenceBindings(run, run.directorIntake.input, "workbench"); }
      catch { return; }
    }
    void processContinuousProduction();
  }, [continuousStatus, pauseContinuousProduction, processContinuousProduction, run, visualAssetGenerating, visualAssetSaving]);

  useEffect(() => {
    if (!projectToRestore || !recoveryReadReady) return;
    let active = true; contextReadyRef.current = false; setProjectContext("loading");
    const generation = ++projectRestoreGenerationRef.current;
    setNotice(STORYBOARD_RECOVERY_NOTICE);
    const clearRecoveryNotice = () => setNotice(current =>
      active && generation === projectRestoreGenerationRef.current ? clearStoryboardRecoveryNotice(current) : current);
    void cloud.restore(projectToRestore).then(document => {
      if (!active || generation !== projectRestoreGenerationRef.current) return;
      const normalized = normalizeRun(document);
      if (!normalized || normalized.id !== projectToRestore) { clearRecoveryNotice(); setProjectContext("error"); setProjectContextError("项目不存在、无权访问或读取失败；本地未保存内容仍保留，请重新读取。"); return; }
      // Reapply local edits only against unchanged saved business content.
      // Monitoring timestamps/statuses can never make a stale draft win a conflict.
      const recovery = initialRecoveryRef.current;
      const base = storyboardRecoveryContentFingerprint(normalized);
      const result = inspectStoryboardRecoveryEdits(normalized, recovery);
      if (recovery && (result.status === "conflict" || !recovery.baseContentFingerprint)) {
        setRecoveryConflictDraft(recovery.run);
        try {
          preserveStoryboardRecoveryConflict(sessionStorage, recoveryKeyRef.current, recovery);
          setNotice("云端项目已有新内容，本地未保存稿已另行保留；可下载未保存稿，不会覆盖云端任务。");
        } catch {
          recoveryOverwriteBlockedRef.current = true;
          setNotice("浏览器未能另存冲突稿，原恢复记录已保留；请下载本地未保存稿，并及时保存新编辑。");
        }
      }
      const restored = result.run;
      if (hasSubmittedWork(normalized) || recovery?.baseContentFingerprint) submittedRunIdsRef.current.add(normalized.id);
      confirmedRecoveryBaseRef.current = base;
      runRef.current = restored; setRun(restored); setConfirmedProjectSnapshot(normalized.id + ":" + JSON.stringify(createStoryboardPersistenceSnapshot(normalized))); contextReadyRef.current = true; setProjectContext("ready"); setStorageReady(true);
      clearRecoveryNotice();
    }).catch(() => {
      if (!active || generation !== projectRestoreGenerationRef.current) return;
      clearRecoveryNotice();
      contextReadyRef.current = false;
      setProjectContext("error"); setProjectContextError("项目草稿未通过完整性校验，原记录仍保留；请重新读取，不会覆盖为空项目。");
    });
    return () => {
      active = false;
      if (generation === projectRestoreGenerationRef.current) contextReadyRef.current = false;
    };
  }, [cloud.restore, projectToRestore, projectRestoreAttempt, recoveryReadReady]);

  const restoreUnsavedRun = (id: string) => {
    const current = runRef.current;
    if (!contextReadyRef.current || navigationRef.current || requestedProjectId || projectToRestore || historyPage ||
      current.id !== run.id || hasStoryboardProjectContent(current) || hasSubmittedWork(current) || confirmedProjectSnapshot ||
      submittedRunIdsRef.current.has(current.id) || batchAuthorizationRef.current || referenceUploadOperationRef.current) return;
    try {
      const draft = readUnsubmittedRun(sessionStorage, recoveryKeyRef.current, id);
      const restored = draft && normalizeRun(draft.run);
      if (!restored || hasSubmittedWork(restored) || isReferenceSessionId(restored.id) || discardedRecoveryRunIdsRef.current.has(id)) {
        setNotice("此草稿已不可用，请到项目历史查看已保存的版本。");
        return;
      }
      workspaceGenerationRef.current++;
      runRef.current = restored;
      setRun(restored);
      setLocalRunChoices([]);
      setNotice("已找回本页草稿。请核对提示词和素材，点击“保存项目”后可跨设备查看。");
    } catch { setNotice("暂时无法读取本页草稿，请检查浏览器存储。"); }
  };
  const downloadRecoveryDraft = (draft = recoveryConflictDraft) => {
    if (!draft) return;
    const blob = new Blob([JSON.stringify(createStoryboardPersistenceSnapshot(draft), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, "分镜-本地未保存稿.json");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const startFreshWorkspace = useCallback((discardLocalRecovery = false) => {
    if (!discardLocalRecovery && !recoveryReadReady) return;
    const previous = initialRecoveryRef.current;
    try {
      if (previous && recoveryKeyRef.current && !discardLocalRecovery) {
        try { preserveStoryboardRecoveryConflict(sessionStorage, recoveryKeyRef.current, previous); }
        catch {
          // A distinct older conflict is retained. A second bounded slot lets
          // the user leave this project without discarding either draft.
          preserveStoryboardRecoveryConflict(sessionStorage, `${recoveryKeyRef.current}:new-workspace`, previous, recoveryKeyRef.current);
          setRecoveryExtraDraft(previous.run);
        }
      }
      // Reuse the loaded catalogs. A reset does not remount the editor or refetch its models.
      const fresh = withStoryboardModelSelection(createRun(), imageModelsRef.current, videoModelsRef.current, true);
      const discardedRunIds = [runRef.current.id, initialProjectIdRef.current, previous?.run.id || ""];
      if (discardLocalRecovery) for (const id of discardedRunIds) if (id) discardedRecoveryRunIdsRef.current.add(id);
      // Invalidate reads and queued edits before releasing the old workspace.
      workspaceGenerationRef.current++;
      projectRestoreGenerationRef.current++;
      initialProjectIdRef.current = "";
      initialRecoveryRef.current = null;
      confirmedRecoveryBaseRef.current = "";
      recoveryOverwriteBlockedRef.current = false;
      if (projectAutosaveRef.current) window.clearTimeout(projectAutosaveRef.current.timer);
      projectAutosaveRef.current = null;
      for (const timer of imageAutoResumeTimersRef.current.values()) window.clearTimeout(timer);
      imageAutoResumeTimersRef.current.clear();
      batchAuthorizationRef.current = null;
      continuousAuthorizationRef.current = null;
      visualAssetBatchRef.current = null;
      videoBatchPreflightRef.current = false;
      agentHandoffConsumedRef.current = true;
      automaticAgentImportRef.current = "";
      agentImportBusyRef.current = false;
      referenceUploadOperationRef.current = null;
      visualAssetMutationRef.current = false;
      visualAssetGenerationRef.current = false;
      visibleReferenceChoicesRef.current = null;
      referenceDisplayContextRef.current = fresh.id;
      runRef.current = fresh;
      setRun(fresh);
      setAgentHandoff({ status: "hidden" });
      setGeneralScriptHandoff({ status: "hidden" });
      setGeneralScriptImportedRunId("");
      setBatchMode("");
      setContinuousStatus("idle");
      setContinuousMessage("");
      setReferenceDisplayMode("normal");
      setResolvedVisualAssetPlan(null);
      setVisualAssetCandidates([]);
      setVisualAssetSaving(false);
      setVisualAssetGenerating(false);
      setVisualAssetError("");
      setPreviewMedia(null);
      setUploadingCardId("");
      setRecoveryConflictDraft(null);
      setRecoveryExtraDraft(null);
      setSavedRecoveryDrafts([]);
      setCanDiscardRecovery(false);
      setFreshWorkspace(true);
      setRecoveryProjectId("");
      setConfirmedProjectSnapshot("");
      contextReadyRef.current = true;
      navigationRef.current = false;
      setNavigating(false);
      setRecoveryReadReady(true);
      setStorageReady(true);
      setProjectContext("ready");
      setProjectContextError("");
      let storageCleared = true;
      try {
        if (discardLocalRecovery && recoveryKeyRef.current) {
          clearStoryboardWorkspaceRecovery(sessionStorage, recoveryKeyRef.current, discardedRunIds);
          for (const id of discardedRunIds) removeUnsubmittedRun(sessionStorage, recoveryKeyRef.current, id);
        }
        if (agentHandoff.status === "ready" || agentHandoff.status === "imported") {
          storageCleared = acknowledgeAgentWorkbenchHandoffAcrossTabs("storyboard-workbench", userId, agentHandoff.handoff.handoff_id);
        }
        sessionStorage.removeItem(workbenchUserStorageKey(GENERAL_SCRIPT_HANDOFF_STORAGE_KEY, userId));
        sessionStorage.removeItem(workbenchUserStorageKey(GENERAL_SCRIPT_HANDOFF_RECEIPT_STORAGE_KEY, userId));
      } catch { storageCleared = false; }
      router.replace("/storyboard-workbench", { scroll: false });
      setNotice(storageCleared ? "当前工作区已清空，已新建 3 张空卡。已提交任务和历史作品保留。"
        : "当前工作区已清空，已新建 3 张空卡；浏览器暂存未能完全移除，普通入口不会恢复旧内容。历史作品保留。");
    } catch {
      if (previous) setRecoveryExtraDraft(previous.run);
      projectRestoreGenerationRef.current++;
      setNotice(clearStoryboardRecoveryNotice);
      contextReadyRef.current = false;
      setProjectContext("error"); setCanDiscardRecovery(true);
      setProjectContextError("浏览器未能另存当前稿，已有稿件均未覆盖。可以下载稿件，或明确放弃当前本地恢复后新建。");
    }
  }, [agentHandoff, recoveryReadReady, router, userId]);

  useEffect(() => {
    const returningFromHistory = previousHistoryPageRef.current && !historyPage;
    previousHistoryPageRef.current = historyPage;
    if (!returningFromHistory) return;
    if (explicitHistorySelectionRef.current) { explicitHistorySelectionRef.current = false; return; }
    if (view === "workbench" && !requestedEntryProjectId) startFreshWorkspace(true);
  }, [historyPage, requestedEntryProjectId, startFreshWorkspace, view]);

  const preferredVideoPresetActive = Boolean(run.videoContract && run.videoModelId === run.videoContract.modelId);
  const selectableImageModelCount = imageModels.filter((model) => !storyboardImageModelSelectionIssue(model)).length;
  const durationChoices = useMemo(() => storyboardDurationChoices(videoModels, run.videoContract), [videoModels, run.videoContract]);
  const selectableVideoModelCount = durationChoices.selectable.length;
  const videoLocked = Boolean(batchMode || continuousStatus === "running");
  const activeGeneralScriptHandoff = generalScriptHandoff.status === "ready" || generalScriptHandoff.status === "imported"
    ? generalScriptHandoff.handoff
    : null;
  const activeGeneralScriptPreview = activeGeneralScriptHandoff?.bridge.preview;
  const handoffImportBlocked = run.cards.some((card) => (
    imageAttemptNeedsResolution(card)
    || isActiveVideoStatus(card.videoStatus)
  ));

  useEffect(() => {
    if (!storageReady || !contextReadyRef.current || projectContext !== "ready" || referenceDisplayContextRef.current === run.id) return;
    referenceDisplayContextRef.current = run.id;
    setReferenceDisplayMode(resolveStoryboardExecutionMode(run) === "chained" ? "chained" : resolveStoryboardExecutionMode(run) === "reference" ? "reference" : "normal");
  }, [projectContext, run.id, run.visualAssetPlan, storageReady]);
  const [picker, setPicker] = useState<StoryboardPicker>(null);
  const railRef = useRef<HTMLElement>(null);
  const previousPicker = useRef<StoryboardPicker>(null);
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail || !compactEditor) return;
    if (picker) {
      const target = rail.querySelector<HTMLElement>(".sbw-model-section:not([hidden]) .sbw-model-list button.is-active:enabled")
        || rail.querySelector<HTMLElement>(".sbi-back");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    } else if (previousPicker.current) {
      const trigger = rail.querySelector<HTMLElement>('[data-picker="' + previousPicker.current + '"]');
      trigger?.focus({ preventScroll: true });
      trigger?.scrollIntoView({ block: "nearest" });
    }
    previousPicker.current = picker;
  }, [compactEditor, picker]);
  const legacyChain = resolveStoryboardExecutionMode(run) === "chained";
  const arrangeLocked = Boolean(batchMode) || navigating || visualAssetSaving || visualAssetGenerating || projectContext !== "ready"
    || handoffImportBlocked || chainStatus === "running" || continuousStatus === "running";
  const shotPlans = new Map(run.cards.map(card => [card.id, planShot(run, card.id, referenceLimit, plannedImageReferences(run, card))]));
  const dueImages = run.cards.filter(c => !c.removedFromEditor && (c.imageStatus === "idle" || c.imageStatus === "failed") &&
    !c.imageRetryBlocked && !c.imageRecoveryReady && !isCompletedInlineImageReceipt(c) && c.imagePrompt.trim());
  const minimumImageRefs = Math.max(activeImageModel?.requiresImage ? 1 : 0, activeImageModel?.minReferenceImages || 0);
  const imageCounts = new Map(run.cards.map(card => [card.id,
    plannedImageReferences(run, card) + Number(Boolean(shotPlans.get(card.id)?.previousId))]));
  const referenceIssue = (card: WorkbenchCard) => {
    if (legacyChain || !activeImageModel) return "";
    const count = imageCounts.get(card.id)!;
    const shot = shotPlans.get(card.id);
    const castIssue = plannedCastIssue(run, card, imageCapabilities.maxCharacterReferences);
    if (castIssue) return castIssue;
    if (shot?.blocked) return shot.reason;
    if (count > referenceLimit) return referenceLimit ? `最多支持 ${referenceLimit} 张参考图，当前已选 ${count} 张` : "模型不支持参考图，请更换生图模型";
    if (count < minimumImageRefs) return `生图至少需要 ${minimumImageRefs} 张参考图`;
    return "";
  };
  const estimatedRefs = dueImages.map(card => imageCounts.get(card.id)!);
  const totalImageRefs = estimatedRefs.reduce((total, count) => total + count, 0);
  const firstIncompatible = dueImages.find(referenceIssue);
  const estimateBlocked = firstIncompatible ? `分段 ${firstIncompatible.order} · ${referenceIssue(firstIncompatible)}` : "";
  const imageEstimate = estimatedRefs.reduce((sum, count) => sum + storyboardImagePrice(activeImageModel, activeImageResolution, count), 0);

  function quoteHistory(intent: HistoryIntent): HistoryQuote {
    const image = intent.kind === "image";
    const notReady = (reason: string): HistoryQuote => ({ ids: [], reason, cost: "", model: "", fingerprint: "" });
    if (!storageReady || !cloudReady || projectContext !== "ready" || navigating || (historyIntent && requestedProjectId !== run.id))
      return notReady("正在读取项目与模型设置");
    if (batchMode || historySubmitting || visualAssetGenerating || visualAssetSaving || continuousStatus === "running" || chainStatus === "running")
      return notReady("项目正在处理任务，请稍后再试。");
    if (legacyChain && image) return notReady("串联项目需在工作台按前后镜头顺序生成。");
    const selectionIssue = image ? activeImageRatioIssue || publicModelSelectionNotice(activeImageSelectionIssue, "生图模型")
      : publicModelSelectionNotice(activeVideoSelectionIssue, "视频模型");
    if (selectionIssue) return notReady(selectionIssue);
    const wanted = new Set(historyTargets(run.cards, intent).map(c => c.id));
    const candidates = run.cards.filter(c => wanted.has(c.id));
    let issue = "";
    const eligible = candidates.filter(c => {
      const reason = preparingVideoIds.has(c.id) || exportingBoardIds.has(c.id) || imageAttemptNeedsResolution(c) || isActiveVideoStatus(c.videoStatus)
        ? "本段正在处理，请稍后再试。"
        : image ? isCompletedInlineImageReceipt(c) ? "原图已完成，请先读取原结果。" : !c.imagePrompt.trim() ? "请先填写生图提示词。" : referenceIssue(c)
        : videoPromptRequired && !c.videoPrompt.trim() ? "请先填写视频提示词。"
        : storyboardCardVideoInputIssue(activeVideoModel, c, run) || (videoPromptRequired && storyboardVideoPromptViolation(c.videoPrompt)) || "";
      if (reason && !issue) issue = reason;
      return !reason;
    });
    if (!eligible.length) return notReady(issue || "没有可补生成的分段，请刷新后核对任务状态。");
    const ids = eligible.map(c => c.id);
    const auth = buildBatchAuthorization(image ? "images" : "videos", ids);
    if (!auth || (image ? !activeImageModel : !activeVideoModel)) return notReady(!image && activeVideoModel?.billingUnit === "token"
      ? "请先在视频设置填写每段最高扣款金额。" : "模型报价尚未确认，请稍后重试。");
    const price = image ? eligible.reduce((sum, card) => sum + storyboardImagePrice(activeImageModel, activeImageResolution, imageCounts.get(card.id) || 0), 0)
      : [...auth.clips!.values()].reduce((sum, clip) => sum + videoChargeInMinorUnits(clip.price), 0) / 100;
    if (!Number.isFinite(price) || price < 0) return notReady("模型报价尚未确认，请稍后重试。");
    const model = image ? storyboardImageModelName(activeImageModel!) + " · " + activeImageResolution
      : compactVideoModelName(activeVideoModel!, true) + " · " + activeVideoResolution + " · " + [...new Set([...auth.clips!.values()].map(clip => clip.duration))].join(" / ") + " 秒";
    return { ids, model, reason: "", cost: (auth.tokenBilling ? "最多预留" : "预计") + " ¥" + price.toFixed(2), fingerprint: historyAuthorizationKey(auth) };
  }

  async function submitHistory(intent: HistoryIntent, confirmed: HistoryQuote) {
    if (historySubmittingRef.current || navigationRef.current || batchAuthorizationRef.current || !contextReadyRef.current) return;
    const fresh = quoteHistory(intent);
    setHistoryFeedback(true);
    if (!confirmed.ids.length || fresh.reason || fresh.fingerprint !== confirmed.fingerprint || fresh.cost !== confirmed.cost || runRef.current.id !== run.id) {
      setNotice(fresh.reason || "分段或报价已变化，请重新确认。");
      return;
    }
    historySubmittingRef.current = true;
    setHistorySubmitting(true);
    setNotice("正在核对分段与报价…");
    try {
      if (intent.kind === "image") await ordinaryBatchImages(fresh);
      else await batchVideos(fresh);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "任务结果待核对，请刷新查看。");
    } finally {
      historySubmittingRef.current = false;
      setHistorySubmitting(false);
    }
  }

  const changeReferenceDisplayMode = async (mode: "normal" | "reference") => {
    if (arrangeLocked) return;
    if (navigationRef.current || visualAssetMutationRef.current || visualAssetGenerationRef.current || referenceUploadOperationRef.current || boardExportLocksRef.current.size || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size || !contextReadyRef.current) return;
    chainAuthorizationRef.current = null; continuousAuthorizationRef.current = null; batchAuthorizationRef.current = null;
    setChainStatus("idle");
    const current = runRef.current;
    if (mode === "reference" && current.visualAssetPlan?.mode !== "selected") {
      if (!await selectVisualAssetMode("selected", false)) return;
    } else if (mode === "normal" && (current.visualAssetPlan?.mode === "selected" || legacyChain)) {
      if (!await selectVisualAssetMode("off", false)) return;
    } else if (current.smartContinuity) patchRun({ smartContinuity: false });
    if (scopeMountedRef.current) setReferenceDisplayMode(mode);
  };
  const currentVisualAssetUrls = resolvedVisualAssetPlan?.projectId === run.id && resolvedVisualAssetPlan.plan === run.visualAssetPlan ? resolvedVisualAssetPlan.urls : [];
  const assetBindingSummaries = run.cards.map(card => {
    try {
      // Persistence omits signed URLs. Project the same binding used at submit
      // without dirtying the saved document or touching an in-flight snapshot.
      const plan = run.visualAssetPlan;
      const display = plan?.mode === "selected" && currentVisualAssetUrls.length
        ? prepareSelectedCardSourceUpdate({ card, previousPlan: plan, plan, urls: currentVisualAssetUrls, limit: MAX_REFERENCES }).card
        : card;
      return visualAssetBindingSummary(display, plan, currentVisualAssetUrls);
    }
    catch { return { requestedIds: [], boundIds: [], missingIds: [], complete: false, intentionallyEmpty: false }; }
  });
  const assetUsageCounts = Object.fromEntries((run.visualAssetPlan?.assets || []).map(asset => [asset.id, assetBindingSummaries.filter(summary => summary.boundIds.includes(asset.id)).length]));
  const assetUsageSegments = Object.fromEntries((run.visualAssetPlan?.assets || []).map(asset => [asset.id,
    run.cards.filter((_card, index) => assetBindingSummaries[index]?.boundIds.includes(asset.id)).map(card => card.order)]));
  const selectedAssets: DrawerVisualAsset[] = (run.visualAssetPlan?.mode === "selected" ? run.visualAssetPlan.assets : []).flatMap(asset => {
    const candidate = selectedVisualAssetCandidate(asset, visualAssetCandidates, run.id);
    // 平台预设不在 user_files 候选里，按 presetId+revision 兜底，避免已绑定槽位显示“来源不可读取”
    const presetFallback = !candidate && asset.source?.kind === "platform-preset"
      ? presetAssets.find(item => item.presetId === asset.source?.presetId && (asset.source?.presetRevision == null || item.presetRevision === asset.source.presetRevision))
      : undefined;
    const resolved = candidate || presetFallback;
    return resolved ? [{ ...resolved, role: asset.role, planId: asset.id, sceneId: asset.sceneId, sceneZone: asset.sceneZone, cameraCoverage: asset.cameraCoverage, fixedAnchors: asset.fixedAnchors, allowedSegmentKinds: asset.allowedSegmentKinds, derivedFromAssetId: asset.derivedFromAssetId, saved: resolved.saved === true }] : [];
  });


  const openVideoDraftWithStoryboard = (cardId: string) => {
    if (!scopeMountedRef.current || !contextReadyRef.current || navigationRef.current || batchAuthorizationRef.current
      || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size) {
      setNotice("请等待当前分镜操作结束后再发送。");
      return;
    }
    const current = runRef.current;
    const card = current.cards.find(item => item.id === cardId);
    if (!card) return;
    const imageRef = storyboardVideoHandoffImage(card);
    if (!card.videoPrompt.trim() && !imageRef) return;
    if (card.videoPrompt.length > 20_000) { setNotice("视频提示词超过草稿字数上限，请精简后再发送。"); return; }
    try {
      const accountProject = Boolean(requestedEntryProjectId || confirmedProjectSnapshot.startsWith(current.id + ":") || submittedRunIdsRef.current.has(current.id) || hasSubmittedWork(current));
      if (accountProject && !storyboardProjectSnapshotMatches(current, confirmedProjectSnapshot)) {
        setNotice("请先保存当前分镜项目，再发送到视频草稿。");
        return;
      }
      const model = videoModels.find(item => item.id === current.videoModelId);
      const handoffId = stageStoryboardVideoWorkflowDraft({
        ownerUserId: userId, prompt: card.videoPrompt, label: `分镜 ${card.order}`, title: current.title,
        source: { projectId: current.id, cardId: card.id, modelId: current.videoModelId || "",
          modelName: model ? publicModelName(model) : "", ratio: current.ratio,
          duration: storyboardClipTiming(current, card, model).duration,
          resolution: model ? effectiveVideoResolution(model, current.videoResolution) : current.videoResolution || "" },
        imageRef, imageOmitted: !imageRef && Boolean(card.imageUrl || card.imageRecordId),
      });
      if (!handoffId) { setNotice("未能准备交接草稿，请确认当前账号及浏览器存储后重试。"); return; }
      if (!accountProject) {
        window.history.replaceState({ ...window.history.state, storyboardReturnId: handoffId }, "");
        videoHandoffSource = { entryId: handoffId, owner: userId + "\0" + token, run: current };
      }
      router.push(`/video?storyboardHandoff=${encodeURIComponent(handoffId)}`);
    } catch {
      setNotice("暂时无法打开视频草稿，当前分镜已保留。");
    }
  };

  const leaveAssetProject = async (destination: string, { replace = false, saveProject = true } = {}) => {
    if (navigationRef.current || visualAssetGenerationRef.current || visualAssetMutationRef.current || pendingAssetAttempts.length) { setVisualAssetError("请先确认当前生成或保存结果。"); return; }
    navigationRef.current = true; setNavigating(true);
    try {
      if (saveProject && projectContext === "ready" && (!referenceOnly || Boolean(runRef.current.visualAssetWorkspace?.drafts.length || runRef.current.visualAssetWorkspace?.candidates.length))) {
        const snapshot = createStoryboardPersistenceSnapshot(runRef.current);
        const fingerprint = JSON.stringify(snapshot);
        if (!await saveVisualAssetContext(snapshot, true)) throw new Error("项目未保存成功，已保留当前页面，请重试。");
        if (!scopeMountedRef.current || runRef.current.id !== snapshot.id || JSON.stringify(createStoryboardPersistenceSnapshot(runRef.current)) !== fingerprint) throw new Error("项目内容已变化，请确认后再离开。");
      }
      if (replace) router.replace(destination); else router.push(destination);
      // The visual-assets page can reuse this component instance when it
      // returns to the workbench. Release the navigation lock after the
      // durable snapshot is confirmed so project-level actions (including
      // adding a card) are available on the returned workbench.
      navigationRef.current = false;
      setNavigating(false);
    } catch (error) {
      navigationRef.current = false; setNavigating(false);
      setVisualAssetError(error instanceof Error ? error.message : "保存未确认，已保留当前页面。");
    }
  };
  const returnFromAssets = () => {
    const projectId = requestedProjectId || (projectContext === "ready" && !referenceOnly ? run.id : "");
    void leaveAssetProject(projectId ? '/storyboard-workbench?projectId=' + encodeURIComponent(projectId) : '/storyboard-workbench');
  };
  const applyAndReturn = async (mutation: DrawerVisualAssetMutation, save: boolean) => {
    const id = runRef.current.id; const success = await applyVisualAssets(mutation, save);
    if(success && scopeMountedRef.current && runRef.current.id === id && view === "visual-assets") {
      router.push('/storyboard-workbench?projectId=' + encodeURIComponent(id));
      navigationRef.current = false;
      setNavigating(false);
    }
    return success;
  };
  const referenceImageSummary = referenceImageModel && !referenceImageSelectionIssue ? `参考图 ${referenceImageResolution}` : "请选择可用模型";
  // 只给独立的「角色参考」页面用：那里没有顶部工具栏，需要就地选择模型/清晰度/比例。
  // 工作台内不再渲染这套控件，避免与顶部参数重复。
  const modelControls = view === "visual-assets" && <section className="sbw-asset-model-controls" aria-label="参考图生成设置">
    <label>参考图模型<select aria-label="参考图生图模型" value={referenceSettings.modelId} disabled={projectContext !== "ready" || visualAssetGenerating || visualAssetSaving || navigating} onChange={event=>{const model=imageModels.find(item=>item.id===event.target.value);if(model)selectReferenceImageModel(model);}}><option value="" disabled>选择模型</option>{imageModels.map(model=>{const issue=storyboardImageModelSelectionIssue(model);return <option key={model.id} value={model.id} disabled={Boolean(issue)}>{storyboardImageModelName(model)} · {issue ? publicModelSelectionLabel(issue) : '¥'+storyboardImagePrice(model,effectiveImageResolution(model,referenceSettings.resolution)).toFixed(2)}</option>})}</select></label>
    <label>参考图清晰度<select aria-label="参考图清晰度" value={referenceImageResolution} disabled={projectContext !== "ready" || visualAssetGenerating || visualAssetSaving || navigating} onChange={event=>patchReferenceImageSettings({resolution:event.target.value})}>{(referenceImageModel?.resolution_options || [referenceImageResolution]).map(value=><option key={value} value={value}>{value}</option>)}</select></label>
    <label>参考图比例<select aria-label="参考图比例" value={referenceSettings.ratio} disabled={projectContext !== "ready" || visualAssetGenerating || visualAssetSaving || navigating} onChange={event=>patchReferenceImageSettings({ratio:event.target.value as WorkbenchRatio})}>{!referenceImageRatioOptions.includes(referenceSettings.ratio) && <option value={referenceSettings.ratio} disabled>{referenceSettings.ratio}（当前模型不支持）</option>}{referenceImageRatioOptions.map(value=><option key={value} value={value}>{value}</option>)}</select></label><span>{referenceImageSummary}</span>
  </section>;
  const directorConfirmedSlots = run.directorIntake ? new Set(run.visualAssetPlan?.assets.filter(asset => {
    if (hasDirectorSelectedImage(run.directorIntake!, asset)) return true;
    const source = asset.source;
    return (asset.role === "character" || asset.role === "pet") && source?.kind === "generated-image-history" && source.historyRecordId
      && source.assetId === `generated_${source.historyRecordId}` && source.storageKey === undefined
      && run.visualAssetWorkspace?.candidates.some(candidate => candidate.planId === asset.id && candidate.role === asset.role
        && candidate.assetId === source.assetId && candidate.historyRecordId === source.historyRecordId && candidate.storageKey === undefined)
      && hasStoryboardDirectorAssetConfirmation(run.directorIntake?.confirmedAssets, {
        planId: asset.id, sourceAssetId: source.assetId, historyRecordId: source.historyRecordId, role: asset.role,
      });
  }).map(asset => asset.id) || []) : undefined;
  const directorLegacySlots = directorLegacyAssetSlotIds(run);

  // Viewing an existing result is local UI state; it never changes saved media or billing.
  const [cardMediaViews, setCardMediaViews] = useState<Record<string, "image" | "video">>({});
  const switchExistingCardMedia = (card: WorkbenchCard, media: "image" | "video", current: "image" | "video") => {
    if (!card.imageUrl || !card.videoUrl || current === media) return false;
    if (navigationRef.current || visualAssetMutationRef.current || imageSubmissionsRef.current.has(card.id)
      || videoSubmissionsRef.current.has(card.id) || imageAttemptNeedsResolution(card)
      || isActiveVideoStatus(card.videoStatus) || batchMode || exportingBoardIds.has(card.id)) return true;
    setCardMediaViews(views => ({ ...views, [run.id + ":" + card.id]: media }));
    return true;
  };
  // Wheel gestures only scroll the rail. Stepping the selection at an edge used
  // to jump the scrollbar back to the opposite end, so model switching stays a
  // deliberate click.
  const imageModelListRef = useRef<HTMLDivElement | null>(null);
  const videoModelListRef = useRef<HTMLDivElement | null>(null);
  const videoPickerRef = useRef<HTMLDivElement | null>(null);
  const focusVideoSearch = () => {
    if (compactEditor) setPicker(null);
    window.requestAnimationFrame(() => {
      const search = videoPickerRef.current?.querySelector<HTMLInputElement>('input[type="search"]');
      search?.scrollIntoView({ block: "nearest" });
      search?.focus({ preventScroll: true });
      search?.select();
    });
  };
  const focusVideoPicker = () => {
    resetVideoFilters();
    setNotice("请手动改选可用的视频模型，确认时长和价格后再提交。原分段已保留。");
    focusVideoSearch();
  };
  // A single sliding indicator per rail: the bar glides to the selected row
  // instead of blinking off one row and on another.
  const [imageModelIndicator, setImageModelIndicator] = useState<{ top: number; height: number } | null>(null);
  const [modelQuery, setModelQuery] = useState("");
  const [modelFilter, setModelFilter] = useState<StoryboardVideoFilter>("all");
  const imageStars = useModelFavorites("image", userId, imageModels);
  const videoStars = useModelFavorites("video", userId, durationChoices.selectable);
  // An empty collection must never replace the catalog with an empty list.
  const imageFilter = imageStars.count ? imageStars.filter : null;
  const videoFilter = videoStars.count ? videoStars.filter : null;
  useEffect(() => {
    if (!imageStars.count && imageStars.only) imageStars.setOnly(false);
    if (!videoStars.count && videoStars.only) videoStars.setOnly(false);
  }, [imageStars.count, imageStars.only, imageStars.setOnly, videoStars.count, videoStars.only, videoStars.setOnly]);
  const displayedVideoIds = useMemo(() => new Set(videoModels.filter(model => (!videoFilter || videoFilter.has(model.id)) && storyboardVideoFitsFilter(
    model, modelFilter, modelQuery,
    [publicModelName(model), compactVideoModelName(model), storyboardOfferTitle(compactVideoModelName(model, true)), modelChannelCode(model) ? "渠道" + modelChannelCode(model) : "",
      ...model.resolutionOptions, ...Object.values(model.resolutionLabels || {})].join(" "),
  )).map(model => model.id)), [videoModels, modelFilter, modelQuery, videoFilter]);
  const filteredVideoList = videoStars.only || modelFilter !== "all" || Boolean(modelQuery.trim());
  const resetVideoFilters = () => { videoStars.setOnly(false); setModelFilter("all"); setModelQuery(""); };
  const [videoModelIndicator, setVideoModelIndicator] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const measure = (list: HTMLDivElement | null) => {
      const active = list?.querySelector<HTMLButtonElement>("button.is-active");
      return active && list ? { top: active.offsetTop, height: active.offsetHeight } : null;
    };
    const frame = requestAnimationFrame(() => {
      setImageModelIndicator(measure(imageModelListRef.current));
      setVideoModelIndicator(measure(videoModelListRef.current));
    });
    return () => cancelAnimationFrame(frame);
  }, [run.imageModelId, run.videoModelId, imageModels.length, imageFilter, displayedVideoIds, projectContext, view, picker]);

  useEffect(() => {
    const list = videoModelListRef.current;
    if (!list) return;
    // Keep a complete row (or tile on small screens) at the leading edge.
    // Changing a selection should not move the list under the pointer.
    const alignSelection = () => {
      const active = list.querySelector<HTMLButtonElement>("button.is-active");
      if (!active || filteredVideoList) { list.scrollTop = 0; list.scrollLeft = 0; return; }
      if (!compactEditor) {
        list.scrollTop = Math.max(0, active.offsetTop - (list.clientHeight - active.offsetHeight) / 2);
        return;
      }
      const horizontal = list.scrollWidth > list.clientWidth + 2 && list.scrollHeight <= list.clientHeight + 2;
      const offset = (button: HTMLElement) => horizontal ? button.offsetLeft : button.offsetTop;
      const space = horizontal ? list.clientWidth - active.offsetWidth : list.clientHeight - active.offsetHeight;
      const start = offset(active) - Math.max(0, space) / 2;
      const rows = Array.from(list.querySelectorAll<HTMLButtonElement>("button[data-model-id]"));
      const first = rows.find(button => offset(button) >= start) || active;
      const position = Math.max(0, offset(first) - offset(rows[0] || active));
      if (horizontal) list.scrollLeft = position;
      else list.scrollTop = position;
    };
    alignSelection();
    if (!compactEditor || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(alignSelection);
    resize.observe(list);
    return () => resize.disconnect();
  }, [compactEditor, modelQuery, modelFilter, filteredVideoList, videoStars.only, videoModels.length, projectContext, view, picker]);

  const referenceCreation = (<>
    <StoryboardVisualAssetsDrawer legacyTurnaround={run.directorIntake?.phase === "assets"} open={true} onOpenChange={() => undefined} presentation={view === "visual-assets" ? "page" : "inline"} canGenerate={projectContext === "ready" && !navigating} canApply={projectContext === "ready" && !referenceOnly && !navigating && (!requestedSlotId || Boolean(run.visualAssetWorkspace?.drafts.some(draft => draft.planId === requestedSlotId) || run.visualAssetPlan?.assets.some(asset => asset.id === requestedSlotId)))} targetSlotId={requestedSlotId}
        targetPlan={requestedSlotId ? run.visualAssetPlan?.assets.find(item => item.id === requestedSlotId) : undefined}
        onOpenLibrary={openVisualAssetStudio} onSavePrivateFile={savePrivateReferenceFile} resolvingAssets={Boolean(run.visualAssetPlan?.mode === "selected" && resolvedVisualAssetPlan?.plan !== run.visualAssetPlan)} pendingUploads={referenceUploadPending.filter(item => item.contextId === run.id).map(item => ({ planId: item.draft.planId, canRead: Boolean(item.storageKey), unknown: !item.storageKey }))} onReturn={returnFromAssets} modelControls={view === "visual-assets" ? modelControls : undefined} projectId={projectContext === "ready" && !referenceOnly ? run.id : ""}
        key={visualAssetRecoveryRevision} onVisibleCandidatesChange={rememberVisibleReferenceChoices} initialDrafts={run.visualAssetWorkspace?.drafts} onDraftsChange={changeVisualAssetDrafts}
        onDeleteDraft={planId => applyVisualAssets({ type: "remove", slotId: planId }, false, true)}
        requiresExplicitAdoption={Boolean(run.directorIntake)} continuesInWorkbench={run.directorIntake?.phase === "planned"} taskCount={run.cards.length} assetUsageCounts={assetUsageCounts} assetUsageSegments={assetUsageSegments} referenceLimit={referenceLimit} modelName={referenceImageModel ? storyboardImageModelName(referenceImageModel) : ""}
        priceLabel={referenceImageSummary} generationIssue={visualAssetGenerationIssue} candidates={visualAssetCandidates.map(item => ({ ...item, saved: item.saved === true }))}
        selectedAssets={directorConfirmedSlots ? selectedAssets.filter(asset => directorConfirmedSlots.has(asset.planId)) : selectedAssets} selectedSlotIds={run.visualAssetPlan?.mode === "selected" ? run.visualAssetPlan.assets.filter(asset => Boolean(asset.source?.assetId) && (!directorConfirmedSlots || directorConfirmedSlots.has(asset.id))).map(asset => asset.id) : []} loading={visualAssetLoading} generating={visualAssetGenerating} saving={visualAssetSaving} error={visualAssetError}
        pendingRecoveryCount={allAssetAttempts.length} onRecoverPending={recoverPendingAssets}
        onUploadReference={(file, input) => withFirstReferenceAdoption(input, () => uploadReferenceImage(file, input))} onLoadImportImages={loadImportImages} onImportImage={(image, input) => withFirstReferenceAdoption(input, () => importReferenceImage(image, input))}
        onReload={() => loadVisualAssetCandidates()} onGenerate={input => withFirstReferenceAdoption(input, () => generateVisualAsset(input))} onGenerateBatch={generateVisualAssets} onUpdateAsset={updateVisualAssetMetadata} onSaveSelected={saveVisualAssetSelection} onApply={applyAndReturn}
        presetAssets={presetAssets} presetsLoading={presetsLoading} onReloadPresets={loadPresetAssets}
        hasMore={visualAssetNextOffset !== null} onLoadMore={() => loadVisualAssetCandidates(visualAssetNextOffset || 0)} />
  </>);
  if(view === "visual-assets" && (projectContext === "loading" || projectContext === "error")) return <div className="voice-studio-root vs-workbench sbw-root sbw-assets-page"><SubPageHeader title="参考图库" /><p role="status" className="p-6">{projectContext === "loading" ? '正在加载项目…' : projectContextError}</p>{visualAssetError && <p role="alert">{visualAssetError}</p>}<button type="button" disabled={navigating} onClick={returnFromAssets}>返回分镜工作台</button></div>;
  if (waitingForHandoff)
    return <StoryboardLoading
      message={agentHandoff.status === "imported" ? "正在加载项目…"
        : slowImport ? "导入用时较长，正在确认项目和参考图。未提交生成，请勿重复推送。"
        : "正在导入分镜和匹配模型，尚未提交生成…"}
      segments={agentHandoff.status === "ready" || agentHandoff.status === "imported" ? agentHandoff.plan.segments : undefined}
    >
      {slowImport && agentHandoff.status === "imported" &&
        <a className="p-6 underline" href={`/storyboard-workbench?projectId=${encodeURIComponent(run.id)}`}>直接打开已保存的项目</a>}
    </StoryboardLoading>;
  if(view === "visual-assets") return <div className="voice-studio-root vs-workbench sbw-root sbw-assets-page"><SubPageHeader title="参考图库" />{notice && <p className="sbw-asset-context" role="status">{notice}</p>}{referenceCreation}</div>;
  if (!historyPage && projectContext === "loading") return <StoryboardLoading message="正在加载项目…" />;
  if(!historyPage && projectContext === "error") return <div className="voice-studio-root vs-workbench sbw-root"><SubPageHeader title="分镜工作台" /><p role="status" className="p-6">{projectContextError}</p>{projectContext === "error" && <button type="button" onClick={() => setProjectRestoreAttempt(value => value + 1)}>重新读取项目</button>}{recoveryConflictDraft && <button type="button" onClick={() => downloadRecoveryDraft()}>下载本地未保存稿</button>}<button type="button" disabled={!recoveryReadReady} onClick={() => startFreshWorkspace()}>返回新工作台</button>{recoveryExtraDraft && <button type="button" onClick={() => downloadRecoveryDraft(recoveryExtraDraft)}>下载另一份本地稿</button>}{canDiscardRecovery && <button type="button" onClick={() => { if (window.confirm("确认放弃当前本地恢复并新建？云端项目和已有费用记录不会删除。请先下载需要保留的本地稿。")) startFreshWorkspace(true); }}>放弃当前本地恢复并新建</button>}</div>;

  const imageSettingsLocked = Boolean(batchMode || visualAssetGenerating || visualAssetSaving || continuousStatus === "running" || chainStatus === "running");
  const missingImage = run.cards.find(card => !card.removedFromEditor && !card.imageRetryBlocked && hasHistoryContent(card) && !card.imagePrompt.trim() && !card.imageRecoveryReady
    && !isCompletedInlineImageReceipt(card) && (card.imageStatus === "idle" || card.imageStatus === "failed"));
  const emptyBatch = !legacyChain && !run.cards.some(card => card.imageRecoveryReady)
    && (Boolean(missingImage) || !dueImages.length);
  const editorCards = run.cards.filter(card => !card.removedFromEditor);
  const missingVideo = videoPromptRequired && editorCards.find(card => hasHistoryContent(card) && !card.videoPrompt.trim() && card.videoStatus === "idle");
  const promptCount = editorCards.filter(card => card.imagePrompt.trim() || card.videoPrompt.trim()).length;
  const voiceovers = editorCards.map(card => card.narration?.trim()).filter(Boolean);
  const readyImages = editorCards.filter(hasValidatedImage).length;
  const readyVideos = editorCards.filter(card => card.videoStatus === "done" && card.videoUrl).length;
  const contentCount = editorCards.filter(hasHistoryContent).length;
  const shotCountLabel = contentCount === editorCards.length ? `${contentCount} 段` : `有效 ${contentCount} 段 · 空白 ${editorCards.length - contentCount} 段`;
  const working = editorCards.filter(card => isActiveVideoStatus(card.videoStatus) || isActiveVideoStatus(card.imageStatus)).length;
  const needsReview = run.cards.find(card => card.imageStatus === "failed" || card.videoStatus === "failed");
  const promptConflict = videoPromptRequired && run.cards.find(card => card.videoStatus === "idle" && card.videoPrompt.trim() && storyboardVideoPromptViolation(card.videoPrompt));
  const canUndoRemoval = removedShot && removedShot.userId === userId && removedShot.projectId === run.id
    && !navigating && !imageSettingsLocked && !working && removedShot.rest.length === run.cards.length
    && removedShot.rest.every((id, index) => run.cards[index].id === id);
  const undoRemoval = () => {
    const current = runRef.current;
    if (!removedShot || !canUndoRemoval || current !== run || !contextReadyRef.current || navigationRef.current
      || imageSubmissionsRef.current.size || videoSubmissionsRef.current.size) return;
    const cards = [...current.cards];
    cards.splice(removedShot.card.order - 1, 0, removedShot.card);
    const next = { ...current, updatedAt: Date.now(), cards: cards.map((card, index) => ({ ...card, order: index + 1 })) };
    runRef.current = next;
    setRun(next);
    setRemovedShot(null);
  };
  const noModelLabel = (status: string) => status === "loading" ? "正在读取…" : status === "error" ? "读取失败，查看模型" : "选择模型";
  const imageControls = (
    <div className="sbw-control-group is-image">
      <span className="sbw-control-tag">{run.directorIntake?.phase === "assets" ? "三视图比例" : compactEditor ? "画幅" : "分镜图比例"}</span>
      <div className="sbw-ratio-control" role="group" aria-label="图片比例">
        {WORKBENCH_RATIOS.map((value) => {
          const disabled = imageSettingsLocked || !activeImageRatioOptions.includes(value);
          return <button key={value} type="button" data-ratio={value} aria-pressed={activeImageRatio === value} disabled={disabled}
            title={imageSettingsLocked ? "当前生图设置已锁定" : disabled ? "当前图片模型不支持此比例" : `图片比例 ${value}`}
            className={activeImageRatio === value ? "is-active" : ""}
            onClick={() => { imagePreference.current = { id: run.id, ratio: value }; patchRun({ imageRatio: value }); }}>{value}</button>;
        })}
      </div>
      {compactEditor && <span className="sbi-label">清晰度</span>}
      <select className="sbw-resolution-select" aria-label="图片分辨率" value={activeImageResolution} disabled={imageSettingsLocked || imageResolutionChoices.length <= 1} title={nativePixels(activeImageResolution) || (activeImageModel ? "仅当前生图模型支持的清晰度可选" : undefined)} onChange={(event) => patchRun({ imageResolution: event.target.value })}>
        {imageResolutionChoices.map((value) => {
          const supported = imageCapabilities.resolutionOptions.includes(value);
          const pixels = nativePixels(value);
          return <option key={value} label={pixels ? value + " · " + pixels : value} value={value} disabled={!supported}>{value}</option>;
        })}
      </select>
    </div>
  );
  const segmentQuote = run.videoDurationMode !== "auto" && activeVideoModel?.generationReady && activeVideoModel.priceReady && Number.isFinite(activeVideoPrice)
    ? activeVideoModel.explicitlyFree ? "视频生成免费" : `视频 ¥${activeVideoPrice.toFixed(2)}/段，成功后扣费`
    : "";
  const durationHint = activeVideoModel ? storyboardDurationSummary(activeVideoModel) : "请选择视频模型";
  const videoDetails = [segmentQuote, videoDurationNoticeText(activeVideoModel?.durationBehavior)].filter(Boolean).join("\n");
  const durationTitle = compactEditor && videoDetails ? `${durationHint}\n${videoDetails}` : durationHint;
  function videoSelectionFor(model: VideoModel) {
    const isPreferredContractModel = run.videoContract?.modelId === model.id;
    const preferredContract = isPreferredContractModel ? run.videoContract : undefined;
    const previousChoice = videoPreference.current?.id === run.id ? videoPreference.current : undefined;
    const requestedRatio = preferredContract?.ratio || previousChoice?.ratio || run.ratio;
    const requestedDuration = preferredContract?.duration ?? (model.id === run.videoModelId ? activeVideoDuration : previousChoice?.duration ?? run.videoDuration);
    const requestedResolution = preferredContract?.resolution || run.videoResolution;
    const selectionTarget = resolveStoryboardVideoSelection(model, {
      ratio: requestedRatio, duration: requestedDuration, resolution: requestedResolution,
    });
    return { requestedDuration, requestedRatio, requestedResolution, selectionTarget };
  }
  function selectVideoModel(model: VideoModel) {
    if (videoLocked) return;
    const { requestedDuration, requestedRatio, requestedResolution, selectionTarget: resolvedSelection } = videoSelectionFor(model);
    if (storyboardVideoModelSelectionIssue(model, resolvedSelection)) {
      setNotice("型号或时长已更新，请重新选择");
      return;
    }
    const previous = videoPreference.current?.id === run.id ? videoPreference.current : undefined;
    videoPreference.current = { id: run.id, ratio: previous?.ratio ?? run.ratio, duration: previous?.duration ?? run.videoDuration };
    const fullDisplayName = publicModelName(model);
    const supportedRatios = supportedVideoRatios(model);
    const nextRatio = supportedRatios.includes(resolvedSelection.ratio as WorkbenchRatio)
      ? resolvedSelection.ratio as WorkbenchRatio
      : supportedRatios[0] || run.ratio;
    const failedVideoCards = run.cards.filter((card) => card.videoStatus === "failed").length;
    const resettableFailedVideoCards = run.cards.filter((card) => card.videoStatus === "failed" && card.videoRetryable === true && card.videoSameRequestKeyRequired !== true).length;
    const retainedFailedVideoCards = failedVideoCards - resettableFailedVideoCards;
    patchRun({
      videoModelId: model.id,
      videoResolution: resolvedSelection.resolution,
      videoDuration: resolvedSelection.duration,
      ratio: nextRatio,
      cards: resetFailedVideoCardsForModelSwitch(run.cards),
    });
    setNotice([
      compactEditor ? "" : `已选择 ${fullDisplayName}`,
      !isStoryboardImageWorkflow(model) ? "仅按文字生成，分镜图不会提交" : "",
      requestedDuration !== resolvedSelection.duration || requestedResolution !== resolvedSelection.resolution || requestedRatio !== nextRatio
        ? `已匹配 ${nextRatio} · ${videoResolutionDisplayLabel(model, resolvedSelection.resolution)} · ${resolvedSelection.duration} 秒` : "",
      resettableFailedVideoCards > 0 ? `${resettableFailedVideoCards} 个失败任务可按当前模型重新提交` : "",
      retainedFailedVideoCards > 0 ? `${retainedFailedVideoCards} 个原视频任务仍需先查询或按原参数处理` : "",
    ].filter(Boolean).join("，"));
  }
  const videoControls = (
    <div className="sbw-control-group is-video">
      {!compactEditor && <span className="sbw-control-tag">视频比例</span>}
      <div className="sbw-ratio-control" role="group" aria-label="视频比例">
        {WORKBENCH_RATIOS.map(value => <button key={value} type="button" data-ratio={value} aria-pressed={run.ratio === value}
          disabled={Boolean(batchMode) || activeVideoModel?.generationReady === false || preferredVideoPresetActive || !activeVideoRatioOptions.includes(value)}
          title={preferredVideoPresetActive ? `当前预设视频比例 ${run.videoContract!.ratio}` : !activeVideoRatioOptions.includes(value) ? "当前视频模型不支持此比例" : `视频比例 ${value}`}
          className={run.ratio === value ? "is-active" : ""} onClick={() => {
            videoPreference.current = { id: run.id, ratio: value, duration: videoPreference.current?.id === run.id ? videoPreference.current.duration : run.videoDuration };
            patchRun({ ratio: value });
          }}>{value}</button>)}
      </div>
      {compactEditor && <span className="sbi-label">清晰度</span>}
      <select className="sbw-resolution-select" aria-label="视频分辨率" value={activeVideoResolution} disabled={Boolean(batchMode) || activeVideoModel?.generationReady === false || preferredVideoPresetActive || (activeVideoModel?.resolutionOptions.length || 0) <= 1} title={activeVideoModel?.resolutionOptions.length ? videoResolutionDisplayLabel(activeVideoModel, activeVideoResolution) : "清晰度由模型自动确定"} onChange={(event) => patchRun({ videoResolution: event.target.value })}>
        {activeVideoModel?.resolutionOptions.length ? activeVideoModel.resolutionOptions.map((value) => (
          <option key={value} value={value}>{videoResolutionDisplayLabel(activeVideoModel, value)}</option>
        )) : <option value={activeVideoResolution}>自动</option>}
      </select>
      {compactEditor && <span className="sbi-label">时长</span>}
      <StoryboardDurationPicker key={run.id + ":" + run.videoModelId}
        automatic={run.videoDurationMode === "auto" && !preferredVideoPresetActive}
        seconds={activeVideoDuration} choices={activeVideoDurationOptions}
        disabled={videoLocked || preferredVideoPresetActive || !activeVideoModel || Boolean(activeVideoSelectionIssue)}
        title={durationTitle} onSelect={value => {
          if (value === "auto") { patchRun({ videoDurationMode: "auto" }); return; }
          videoPreference.current = { id: run.id, ratio: videoPreference.current?.id === run.id ? videoPreference.current.ratio : run.ratio, duration: value };
          patchRun({ videoDuration: value, videoDurationMode: "manual" });
        }} />
    </div>
  );
  function videoUnitPrice(model: VideoModel, resolution: string) {
    if (model.billingUnit === "token") return videoTokenRateLabel(model, resolution.toLowerCase()).split(" · ")[0];
    return unitPriceLabel(model.priceReady, model.explicitlyFree ? 0 : resolveVideoCharge(model, resolution, 1).publicPrice,
      model.billingUnit === "output_second" ? "秒" : "次");
  }
  const videoCatalogSummary = `${videoModels.length} 个模型 · ${selectableVideoModelCount} 个可选`;
  const videoCatalogHint = videoModelCatalogState === "loading" && videoModels.length === 0 ? "读取中"
    : filteredVideoList ? `匹配 ${displayedVideoIds.size} / ${selectableVideoModelCount}`
    : compactEditor ? `${selectableVideoModelCount} 个可选` : videoCatalogSummary;
  const showImageEstimate = !legacyChain && dueImages.length > 0 && activeImageModel && Number.isFinite(imageEstimate);
  const textOnlyVideo = activeVideoModel && !activeVideoSelectionIssue && !isStoryboardImageWorkflow(activeVideoModel);
  const pickerChannel = (model: ImageModel | VideoModel) => {
    const code = modelChannelCode(model);
    return code ? "渠道" + code : "";
  };
  const modelAdvice = !activeImageModel || !activeVideoModel || activeImageSelectionIssue || activeVideoSelectionIssue
    ? ""
    : textOnlyVideo
      ? "想沿用分镜图的构图和人物，请切换到支持图生视频的模型。"
      : activeImageRatio !== run.ratio
        ? "图片和视频画幅不同，建议统一比例，避免主体在转成视频时被裁切。"
        : !referenceLimit
          ? "当前仅支持文字生图。需要固定人物或商品外观时，请选择支持参考图的模型。"
          : run.videoDurationMode === "auto" && !preferredVideoPresetActive && activeVideoDurationOptions.length > 1
            ? "默认每段 " + activeVideoDuration + " 秒。单段可在视频提示词开头写「时长 " + (activeVideoDurationOptions.find(seconds => seconds > activeVideoDuration) ?? activeVideoDurationOptions[0]) + " 秒」。"
            : "先生成一张分镜图确认构图，再批量生成。每段视频建议只安排一个主要动作。";
  const billing = (!compactEditor || activeImageRatioIssue || showImageEstimate || textOnlyVideo || activeVideoModel?.billingUnit === "token") && (
    <section className="sbw-parameter-info" aria-label="当前模型参数与计费说明">
      <div className="sbw-parameter-info-panel">
        {activeImageRatioIssue && <p role="status" className="sbw-image-ratio-notice">{activeImageRatioIssue}</p>}

        {showImageEstimate &&
          <p aria-live="polite">{estimateBlocked ||
            `生图 ${dueImages.length} 段${totalImageRefs ? " · 参考 " + totalImageRefs + " 张" : ""} · 预计 ¥${imageEstimate.toFixed(2)}`}</p>}
        {!compactEditor && activeVideoModel && segmentQuote &&
          <p className="sbw-segment-quote" aria-live="polite">
            {modelChannelCode(activeVideoModel) && <span>渠道{modelChannelCode(activeVideoModel)} · </span>}
            {segmentQuote}
          </p>}
        {textOnlyVideo &&
          <p role="status">仅按文字生成，不使用分镜图</p>}

        {!compactEditor && <VideoDurationBehaviorNotice durationBehavior={activeVideoModel?.durationBehavior} />}
        {activeVideoModel?.billingUnit === "token" && <label className="sbw-token-budget-label">
          每条视频本次最多自动扣款金额（元）
          <input aria-label="每条视频本次最多自动扣款金额" type="text" inputMode="decimal" autoComplete="off" placeholder="请填写金额" className="sbw-token-budget-input" disabled={Boolean(batchMode)}
            value={tokenChargeConsent?.modelId === activeVideoModel.id && tokenChargeConsent.priceVersion === activeVideoModel.tokenPricing?.priceVersion ? tokenChargeConsent.amount : ""}
            onChange={event => setTokenChargeConsent({ modelId: activeVideoModel.id, priceVersion: activeVideoModel.tokenPricing?.priceVersion || "", amount: event.target.value })} />
          <small>按实际 Token 用量结算；预留不是扣费，超额待确认。批量每条使用同一额度。</small>
        </label>}
      </div>
    </section>
  );

  const saveProjectAction = (
    <button
      type="button"
      className="sbw-save-project"
      onClick={() => void saveCurrentProjectDraft()}
      disabled={!cloudReady || !run.title.trim() || navigating || visualAssetSaving || exportingBoardIds.size > 0 || cloud.message === "正在保存任务…" || storyboardProjectSnapshotMatches(run, confirmedProjectSnapshot)}
    >
      <Save />{cloud.message === "正在保存任务…" ? "保存中…" : "保存项目"}
    </button>
  );
  const historyAction = (
    <span className="sbw-history-action"><NavButton icon={History} label="历史" variant="ghost" onClick={() => { setDrawerOpen(true); setHistoryFeedback(false); setVisualAssetError(""); void cloud.refresh(); }} /></span>
  );

  return (
    <div className="voice-studio-root vs-workbench sbw-root sbw-editor" data-feedback-reference={run.id} data-ratio={activeImageRatio}>
      <div className="sbw-main" hidden={historyPage} aria-hidden={historyPage || undefined}>
      <StoryboardEditorViewport enabled={compactEditor}>
      <SubPageHeader
        workspaceHeader={compactEditor}
        title="分镜工作台"
        icon={<Sparkles className="h-5 w-5" />}
        showThemeSwitcher={false}
        rightSlot={compactEditor
          ? <fieldset className="wb-project-actions" disabled={navigating || visualAssetSaving}>{saveProjectAction}{historyAction}</fieldset>
          : <FeedbackEntry key={userId} token={token} reference={run.id} />}
      />

      <fieldset className="sbw-body" disabled={navigating || visualAssetSaving}><main className="sbw-shell">
        <aside ref={railRef} data-sbi-panel={compactEditor ? (picker ?? "settings") : undefined}
          onKeyDown={event => {
            if (event.key !== "Escape" || !picker) return;
            event.preventDefault();
            event.stopPropagation();
            setPicker(null);
          }}
          className={`${modelRailRestoration.rail}${compactEditor ? ` ${modelRailRestoration.publicRail}` : ""} sbw-model-rail`} aria-label="生成模型">
          {compactEditor && <StoryboardInspector picker={picker} onVideoSearch={focusVideoSearch} onPicker={next => {
            if (next === "image") imageStars.setOnly(false);
            setPicker(next);
          }} billing={billing} advice={modelAdvice}
            image={{
              name: activeImageModel ? storyboardImageModelName(activeImageModel, false) : noModelLabel(imageModelCatalogState),
              icon: activeImageModel && <ModelBadge catalog name={storyboardImageModelName(activeImageModel)} avatarUrl={activeImageModel.avatarUrl}
                identity={[activeImageModel.display_name, activeImageModel.name, activeImageModel.model_name, activeImageModel.provider]} />,
              description: activeImageModel ? [
                storyboardImageModelName(activeImageModel),
                unitPriceLabel(activeImageModel.priceReady, storyboardImagePrice(activeImageModel, activeImageResolution), "张"),
                activeImageModel.referenceImageUnitPrice ? `参考图 ¥${activeImageModel.referenceImageUnitPrice}/张` : "",
              ].filter(Boolean).join(" · ") : noModelLabel(imageModelCatalogState),
              meta: activeImageModel ? [pickerChannel(activeImageModel),
                unitPriceLabel(activeImageModel.priceReady, storyboardImagePrice(activeImageModel, activeImageResolution), "张"),
                activeImageModel.referenceImageUnitPrice ? "参考图另计" : ""].filter(Boolean).join(" · ") : "",
              detail: referenceDisplayMode === "reference" ? "角色图和分镜图共用此设置。" : activeImageModel ? imageCapabilities.referenceCapabilityLabel : "",
              issue: activeImageModel ? publicModelSelectionNotice(activeImageSelectionIssue, "生图模型") : undefined,
              controls: imageControls, disabled: imageSettingsLocked,
            }}
            video={{
              name: activeVideoModel ? storyboardOfferTitle(compactVideoModelName(activeVideoModel, true)) : noModelLabel(videoModelCatalogState),
              description: activeVideoModel ? [compactVideoModelName(activeVideoModel), videoDetails].filter(Boolean).join("\n") : noModelLabel(videoModelCatalogState),
              issue: activeVideoModel ? publicModelSelectionNotice(activeVideoSelectionIssue, "视频模型") : undefined,
              icon: activeVideoModel && <ModelBadge catalog name={publicModelName(activeVideoModel)} avatarUrl={activeVideoModel.avatarUrl}
                identity={[activeVideoModel.display_name, activeVideoModel.name, activeVideoModel.id]} />,
              meta: activeVideoModel ? [pickerChannel(activeVideoModel), videoUnitPrice(activeVideoModel, activeVideoResolution)].filter(Boolean).join(" · ") : "",
              detail: activeVideoModel ? storyboardSelectionLabel(isStoryboardImageWorkflow(activeVideoModel), activeVideoModel) : "",
              controls: videoControls, disabled: videoLocked,
            }}
          />}
          <section hidden={compactEditor && picker !== "image"} className="sbw-model-section sbw-image-model-section" aria-label="生图模型">
            <header><span>生图模型</span>
              <small className="sbw-model-hint" title={`${imageModels.length} 个模型 · ${selectableImageModelCount} 个可选`}>{imageModelCatalogState === "loading" && !imageModels.length ? "读取中" : `${selectableImageModelCount} 个可选`}</small>
              {!!imageModels.length && <ModelFavoriteFilter favorites={imageStars} scope="生图"/>}
            </header>
            {imageModelCatalogState === "loading" && imageModels.length === 0 && (
              <p className="sbw-model-catalog-state" role="status"><Loader2 className="animate-spin" />正在读取可用生图模型…</p>
            )}
            {imageModelCatalogState === "error" && imageModels.length > 0 && (
              <div className="sbw-model-catalog-state is-error" role="status">目录更新失败，正在显示上次结果。<button type="button" onClick={() => setModelCatalogReloadKey(n => n + 1)}>重新读取</button></div>
            )}
            {imageModelCatalogState === "error" && imageModels.length === 0 && (
              <div className="sbw-model-catalog-state is-error" role="alert"><span>生图模型暂时无法读取</span><button type="button" onClick={() => setModelCatalogReloadKey((value) => value + 1)}><RotateCcw />重新加载</button></div>
            )}
            {imageModelCatalogState === "ready" && imageModels.length === 0 && (
              <div className="sbw-model-catalog-state"><span>当前暂无已配置生图模型</span><button type="button" onClick={() => setModelCatalogReloadKey((value) => value + 1)}><RotateCcw />重新加载</button></div>
            )}
            {imageModelCatalogState === "ready" && imageModels.length > 0 && run.imageModelId && !activeImageModel && <p role="status">原生图模型当前不可选，请手动选择。</p>}
            <div className="sbw-model-list sbw-image-model-list" ref={imageModelListRef}>
              {imageModelIndicator && <span className="sbw-model-indicator" aria-hidden="true" style={{ height: imageModelIndicator.height, transform: `translateY(${imageModelIndicator.top}px)` }} />}
              {imageModels.map((model) => {
                if (imageFilter && !imageFilter.has(model.id)) return null;
                const capabilities = getImageModelCapabilities(model);
                const displayName = storyboardImageModelName(model);
                const channelCode = compactEditor ? modelChannelCode(model) : "";
                const modelLimit = capabilities.supportsReferenceInput ? Math.min(MAX_REFERENCES, capabilities.maxReferenceImages) : 0;
                const imageUse = !modelLimit ? "仅文本生图" : [
                  "参考图 ≤ " + modelLimit + " 张",
                  capabilities.maxCharacterReferences > 1 ? "最多 " + capabilities.maxCharacterReferences + " 个角色" : "单主体",
                ].join(" · ");
                const brand = resolveModelBrand(displayName, model.display_name, model.name, model.model_name, model.provider) || "generic";
                const preferredResolution = effectiveImageResolution(model, run.imageResolution);
                const selectionIssue = storyboardImageModelSelectionIssue(model);
                // Show every tier the catalog actually allows, not just the default,
                // so a model that supports 1K/2K/4K never looks like a 1K-only model.
                const resolutionSummary = capabilities.resolutionOptions.length
                  ? capabilities.resolutionOptions.join("/")
                  : preferredResolution;
                return (
                  <Fragment key={model.id}>
                  <button
                    type="button"
                    disabled={Boolean(selectionIssue) || imageSettingsLocked}
                    data-model-brand={brand}
                    data-model-id={model.id}
                    data-model-selectable={selectionIssue ? "false" : "true"}
                    data-reference-limit={modelLimit}
                    className={run.imageModelId === model.id ? "is-active" : ""}
                    aria-pressed={run.imageModelId === model.id}
                    aria-label={selectionIssue ? `${displayName} 当前未开放` : `选择生图模型：${displayName}`}
                    aria-disabled={Boolean(selectionIssue) || imageSettingsLocked}
                    title={displayName}
                    onClick={() => { selectImageModel(model); setPicker(null); }}
                  >
                    <ModelBadge
                      className="sbw-model-icon"
                      name={displayName}
                      avatarUrl={model.avatarUrl}
                      identity={[model.display_name, model.name, model.model_name, model.provider]}
                      selected={run.imageModelId === model.id}
                      availability={selectionIssue ? "unavailable" : "ready"}
                    />
                    <span className="sbw-model-copy">
                      <strong title={displayName}>
                        <span className="sbw-model-name">{channelCode ? storyboardImageModelName(model, false) : displayName}</span>
                      </strong>
                      <small className="sbw-model-meta" title={`默认 ${capabilities.defaultResolution} · ${capabilities.referenceCapabilityLabel}`}>
                        {channelCode && <span className="sbw-model-channel">渠道{channelCode}</span>}
                        <span className="sbw-model-tier" title={`支持 ${resolutionSummary}`}>{preferredResolution}</span>
                        <span className="sbw-model-price" title={capabilities.resolutionOptions.map(res => res + " · " + unitPriceLabel(model.priceReady, storyboardImagePrice(model, res), "次")).join("，") + (model.referenceImageUnitPrice ? " · 参考图另计 ¥" + model.referenceImageUnitPrice + "/张" : "")}>{unitPriceLabel(model.priceReady, storyboardImagePrice(model, preferredResolution), "次")}</span>
                        {!compactEditor && <span className="sbw-model-cap">{capabilities.referenceCapabilityLabel}</span>}

                      </small>
                      {compactEditor && <span className="sbw-model-cap" title={capabilities.referenceCapabilityLabel}>{imageUse}</span>}
                      {showAdminModelIds && (
                        <span
                          className="sbw-model-id-copy"
                          role="button"
                          tabIndex={0}
                          title={`点击复制模型 ID：${model.id}`}
                          aria-label={`复制生图模型 ID：${model.id}`}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void copyAdminModelId(model.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            event.stopPropagation();
                            void copyAdminModelId(model.id);
                          }}
                        >
                          <code>ID: {model.id}</code><ClipboardCopy aria-hidden="true" />
                        </span>
                      )}
                    </span>
                  </button>
                  <ModelStar favorites={imageStars} id={model.id} name={displayName}/>
                  </Fragment>
                );
              })}
            </div>
          </section>

          <section hidden={compactEditor && picker === "image"} className="sbw-model-section sbw-video-model-section" aria-label="视频模型">
            <header><span>视频模型</span><button type="button" className="sbw-icon-button" aria-label="刷新视频模型目录" title="重新读取当前模型与报价" disabled={videoModelCatalogState === "loading" || Boolean(batchMode)} onClick={() => setModelCatalogReloadKey(v => v + 1)}><RefreshCw size={14} /></button><small className="sbw-model-hint" title={videoModels.length ? videoCatalogSummary : undefined}>{videoCatalogHint}</small>
              {!!videoModels.length && <ModelFavoriteFilter favorites={videoStars} scope="视频"/>}
            </header>
            {activeChannelPause && <p className="sbw-model-catalog-state" role="status">{activeChannelPause}</p>}
            {videoModelCatalogState === "loading" && videoModels.length === 0 && (
              <p className="sbw-model-catalog-state" role="status"><Loader2 className="animate-spin" />正在读取可用视频模型…</p>
            )}
            {videoModelCatalogState === "error" && videoModels.length > 0 && (
              <div className="sbw-model-catalog-state is-error" role="status">目录更新失败，正在显示上次结果。可点击刷新重试。</div>
            )}
            {videoModelCatalogState === "error" && videoModels.length === 0 && (
              <div className="sbw-model-catalog-state is-error" role="alert"><span>视频模型暂时无法读取</span><button type="button" onClick={() => setModelCatalogReloadKey((value) => value + 1)}><RotateCcw />重新加载</button></div>
            )}
            {videoModelCatalogState === "ready" && videoModels.length === 0 && (
              <div className="sbw-model-catalog-state"><span>当前暂无已添加的视频模型</span><button type="button" onClick={() => setModelCatalogReloadKey((value) => value + 1)}><RotateCcw />重新加载</button></div>
            )}
            {videoModelCatalogState === "ready" && videoModels.length > 0 && run.videoModelId && !activeVideoModel && <p role="status">原视频模型当前不可选，请手动选择。</p>}
            {!!videoModels.length && <div className="sbw-video-picker" ref={videoPickerRef}>
              <div className={modelRailRestoration.searchRow}>
                <ModelSearch label="搜索视频模型或渠道" placeholder="搜索型号、渠道或画质" value={modelQuery} onChange={setModelQuery}/>
              </div>
              <div className="sbw-filter-options" role="group" aria-label="筛选视频模型">
                {([["all", "全部可用"], ["image", "图生视频"], ["second", "按秒图生"]] as const).map(([value, text]) =>
                  <button key={value} type="button" aria-pressed={modelFilter === value}
                    onClick={() => setModelFilter(value)}>{text}</button>)}
              </div>
              {activeVideoModel && activeVideoSelectionIssue &&
                <p className="sbw-model-catalog-state" role="status">原型号 {compactVideoModelName(activeVideoModel)} 当前不能提交，请重新选择。旧任务保留。</p>}
              {filteredVideoList && displayedVideoIds.size > 0 && activeVideoModel && !activeVideoSelectionIssue && !displayedVideoIds.has(activeVideoModel.id) &&
                <button className="sbw-reveal-selection" type="button" title={publicModelName(activeVideoModel)}
                  onClick={resetVideoFilters}>仍选用 {compactVideoModelName(activeVideoModel)} · 查看</button>}
              {displayedVideoIds.size === 0 && (selectableVideoModelCount === 0
                ? <p className="sbw-model-catalog-state" role="status">暂时没有适用型号，请刷新目录。</p>
                : <ModelEmpty favorites={videoStars} reset={resetVideoFilters}/>)}
            </div>}
            <div className="sbw-model-list sbw-video-model-list" ref={videoModelListRef}>
              {videoModelIndicator && <span className="sbw-model-indicator" aria-hidden="true" style={{ height: videoModelIndicator.height, transform: `translateY(${videoModelIndicator.top}px)` }} />}
              {videoModels.map((model) => {
                if (!displayedVideoIds.has(model.id)) return null;
                const displayName = storyboardOfferTitle(compactVideoModelName(model, true));
                const fullDisplayName = publicModelName(model);
                const brand = resolveModelBrand(displayName, model.display_name, model.name, model.id) || "generic";
                const channelCode = modelChannelCode(model);
                const channelLabel = channelCode ? `渠道${channelCode}` : "";
                const { selectionTarget } = videoSelectionFor(model);
                const preferredResolution = selectionTarget.resolution;
                const imageWorkflow = isStoryboardImageWorkflow(model);
                const inputLabel = storyboardSelectionLabel(imageWorkflow, model);
                const lengthLabel = storyboardDurationSummary(model).replace(/^固定\s*/u, "").replace(/\s+/gu, "");
                const availabilityHint = channelPauses.get(model.id)?.reason || "";
                return (
                  <Fragment key={model.id}>
                  <button
                    type="button"
                    disabled={videoLocked}
                    data-model-brand={brand}
                    data-model-id={model.id}
                    data-model-selectable="true"
                    className={run.videoModelId === model.id ? "is-active" : ""}
                    aria-pressed={run.videoModelId === model.id}
                    aria-label={`选择视频模型：${fullDisplayName} ${channelLabel} ${inputLabel}`}
                    aria-disabled={videoLocked}
                    title={[fullDisplayName, inputLabel, availabilityHint].filter(Boolean).join(" · ")}
                    onClick={() => selectVideoModel(model)}
                  >
                    <ModelBadge
                      className="sbw-model-icon"
                      name={displayName}
                      avatarUrl={model.avatarUrl}
                      identity={[model.display_name, model.name, model.id]}
                      selected={run.videoModelId === model.id}
                      catalog={compactEditor}
                      availability="ready"
                    />
                    <span className="sbw-model-copy">
                      <strong title={fullDisplayName}><span className="sbw-model-name">{!imageWorkflow && !/文生|文字/u.test(displayName) ? "仅文字 · " : ""}{displayName}</span></strong>
                      <small className="sbw-model-meta" title={[channelLabel, inputLabel, videoModelInputHint(model)].filter(Boolean).join(" · ")}>
                        {channelLabel && <span className="sbw-model-channel">{channelLabel}</span>}
                        {model.generationReady !== false && <span className="sbw-model-tier">{videoResolutionDisplayLabel(model, preferredResolution)}</span>}
                        {compactEditor && <span className={modelRailRestoration.length}>{lengthLabel}</span>}
                        <span className="sbw-model-price">{videoUnitPrice(model, preferredResolution)}</span>
                        {!compactEditor && inputLabel && <span className="sbw-model-need">{inputLabel}</span>}

                      </small>
                      {showAdminModelIds && (
                        <span
                          className="sbw-model-id-copy"
                          role="button"
                          tabIndex={0}
                          title={`点击复制模型 ID：${model.id}`}
                          aria-label={`复制视频模型 ID：${model.id}`}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void copyAdminModelId(model.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            event.stopPropagation();
                            void copyAdminModelId(model.id);
                          }}
                        >
                          <code>ID: {model.id}</code><ClipboardCopy aria-hidden="true" />
                        </span>
                      )}
                    </span>
                  </button>
                  <ModelStar favorites={videoStars} id={model.id} name={fullDisplayName}/>
                  </Fragment>
                );
              })}
            </div>
          </section>
        </aside>

        <div className="sbw-workspace">
          {agentHandoff.status !== "hidden" && (
            <section
              className={compactEditor && agentHandoff.status === "imported" ? "sbi-receipt" : "sbw-toolbar"}
              data-testid="agent-storyboard-handoff-preview"
              aria-label="创作 Agent 分镜交接预览"
              aria-live="polite"
            >
              {compactEditor && agentHandoff.status === "imported" ? (
                <span>{agentHandoff.plan.phase === "assets" ? "角色提示词已就绪，请先确认三视图" :
                  `已导入 ${agentHandoff.plan.segments.length} 段 · ${agentHandoff.plan.settings.aspectRatio} · 每段 ${agentHandoff.plan.settings.targetDurationSeconds} 秒${agentHandoff.plan.intakeVerified ? "" : "（草稿，请核对）"}`}
                  {agentHandoff.plan.visualAssetPlan?.assets.length ? ` · 含 ${agentHandoff.plan.visualAssetPlan.assets.length} 个视觉资产` : ""}</span>
              ) : <div className="sbw-toolbar-settings">
                {agentHandoff.status === "ready" || agentHandoff.status === "imported" ? (
                  <>
                    <div className="sbw-control-group is-image">
                      <span className="sbw-control-tag">创作 Agent 交接</span>
                      <strong>{agentHandoff.plan.phase === "assets" ? storyboardIdentityAssetLabel(agentHandoff.plan.visualAssetPlan) : `${agentHandoff.plan.segments.length} 个生产段`}</strong>
                      <span>{agentHandoff.plan.settings.aspectRatio} · {agentHandoff.plan.settings.animationStyle}</span>
                    </div>
                    <div className="sbw-control-group is-video">
                      <span className="sbw-control-tag">内容核对</span>
                      <span>{!agentHandoff.plan.intakeVerified ? "提示词草稿：请核对分段、比例、时长和原提示词；原回复保持完整。" : agentHandoff.plan.phase === "assets" ? "先生成并采用角色三视图，再续写分镜提示词" : agentHandoff.plan.promptDraft ? "已读取原接收卡和成组图、视频提示词；生成前请核对内容。" : "文案、生图 Prompt、视频 Prompt、时长与连续性已校验"}{agentHandoff.plan.visualAssetPlan?.assets.length ? ` · 含 ${agentHandoff.plan.visualAssetPlan.assets.length} 个视觉资产` : ""}</span>
                    </div>
                  </>
                ) : (
                  <div className="sbw-control-group is-video">
                    <span className="sbw-control-tag">交接不可用</span>
                    <strong>{agentHandoff.error}</strong>
                    <span>现有工作台未被覆盖，也没有调用模型</span>
                  </div>
                )}
              </div>}
              {(agentHandoff.status === "ready" || agentHandoff.status === "imported") && agentHandoff.plan.importWarnings?.length ? (
                <p role="note" style={{ margin: "12px 0 0", lineHeight: 1.7 }}>{agentHandoff.plan.importWarnings.join(" ")}</p>
              ) : null}
              <div className="sbw-toolbar-actions">
                {agentHandoff.status === "ready" && (
                  <button
                    type="button"
                    className="is-primary"
                    data-testid="agent-storyboard-handoff-confirm"
                    disabled={handoffImportBlocked || imageModelCatalogState === "loading" || videoModelCatalogState === "loading"}
                    onClick={confirmAgentHandoff}
                    title="只把结构化双 Prompt 建成分段卡，不调用模型、不扣费"
                  >
                    <ClipboardPaste />{slowImport && importReleased ? "手动导入（不生成）" : "确认导入（不生成）"}
                  </button>
                )}
                {agentHandoff.status === "imported" && (
                  <span data-testid="agent-storyboard-handoff-complete">未生成、未扣费</span>
                )}
                <button type="button" onClick={() => setAgentHandoff({ status: "hidden" })}>关闭提示</button>
              </div>
            </section>
          )}

          {generalScriptHandoff.status !== "hidden" && (
            <section
              className="sbw-toolbar"
              data-testid="general-script-handoff-preview"
              aria-label="通用短剧导入预览"
              aria-live="polite"
            >
              <div className="sbw-toolbar-settings">
                {activeGeneralScriptPreview ? (
                  <>
                    <div className="sbw-control-group is-image">
                      <span className="sbw-control-tag">通用短剧交接</span>
                      <strong>{activeGeneralScriptPreview.title}</strong>
                      <span>{activeGeneralScriptPreview.episodeCount} 集 · {activeGeneralScriptPreview.segmentCount} 个生产段 · {activeGeneralScriptPreview.aspectRatio}</span>
                    </div>
                    <div className="sbw-control-group is-video">
                      <span className="sbw-control-tag">仅预览</span>
                      <strong>生图 Prompt + 视频 Prompt</strong>
                      <span>{activeGeneralScriptPreview.animationStyle}</span>
                    </div>
                    <div className="sbw-control-group is-video">
                      <span className="sbw-control-tag">表演约束</span>
                      <strong>{activeGeneralScriptPreview.silentNarration ? "无对白口型（嘴部自然闭合）" : "按剧本表演模式"}</strong>
                      <span>{activeGeneralScriptPreview.silentNarration ? "后期旁白；表情、动作、视线和语义道具推进" : "确认后仍需人工检查分段表演"}</span>
                    </div>
                    <div className="sbw-control-group is-image">
                      <span className="sbw-control-tag">追溯包</span>
                      <strong>animation_reverse_package.v1</strong>
                      <span>{activeGeneralScriptHandoff?.bridge.handoffMetadata.animationReversePackage.project_id}</span>
                    </div>
                    {!activeGeneralScriptHandoff?.bridge.workbenchImport.workbenchRatio && (
                      <div className="sbw-control-group is-video">
                        <span className="sbw-control-tag">画幅提醒</span>
                        <strong>原始 {activeGeneralScriptPreview.aspectRatio} 已写入双 Prompt 与机器包</strong>
                        <span>当前工作台不自动改动现有比例，请确认模型支持后手动选择</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="sbw-control-group is-video">
                    <span className="sbw-control-tag">交接不可用</span>
                    <strong>{generalScriptHandoff.status === "error" ? generalScriptHandoff.error : "未找到可导入内容"}</strong>
                    <span>{generalScriptHandoff.status === "error" ? `错误代码：${generalScriptHandoff.code}` : ""}</span>
                  </div>
                )}
              </div>
              <div className="sbw-toolbar-actions">
                {generalScriptHandoff.status === "ready" && (
                  <button
                    type="button"
                    className="is-primary"
                    data-testid="general-script-handoff-confirm"
                    disabled={handoffImportBlocked}
                    onClick={confirmGeneralScriptHandoff}
                    title="只把双 Prompt 建成分段卡，不调用模型、不扣费"
                  >
                    <ClipboardPaste />确认导入（不生成）
                  </button>
                )}
                {generalScriptHandoff.status === "imported" && (
                  <span data-testid="general-script-handoff-complete">已导入；未调用模型、未扣费</span>
                )}
                <button type="button" onClick={() => setGeneralScriptHandoff({ status: "hidden" })}>关闭提示</button>
              </div>
            </section>
          )}

          <section className="sbw-project-heading" aria-label="当前项目">
            <h2 className="sbw-task-step-heading">{compactEditor ? `分镜 · ${shotCountLabel}` : "分段分镜"}</h2>

            <input title="点击修改项目名称" placeholder="项目名称" aria-label="项目名称" value={run.title} maxLength={120}
              onChange={event => { setNamedProjectId(run.id); patchRun({ title: event.target.value.slice(0, 120) }); }}
              onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
            <small role="status">{storyboardProjectSnapshotMatches(run, confirmedProjectSnapshot) ? "项目已保存" : cloud.message && cloud.message !== "任务已保存" && cloud.message !== "已读取任务" ? cloud.message : !confirmedProjectSnapshot && !hasSubmittedWork(run) ? localRunStatus === "error" ? "浏览器暂存失败，请立即保存项目" : hasStoryboardProjectContent(run) ? localRunStatus === "stored" ? "已暂存在此标签页，关闭前请保存项目" : "尚未保存" : "新项目" : "有未保存更改"}</small>
            {!confirmedProjectSnapshot && !projectToRestore && !hasStoryboardProjectContent(run) && !hasSubmittedWork(run) && localRunChoices.length > 0 && <>
              <button type="button" className="sbw-clear-empty-cards" disabled={navigating || visualAssetSaving || Boolean(uploadingCardId)}
                onClick={() => restoreUnsavedRun(localRunChoices[0].id)} title={localRunChoices[0].title}>恢复上次输入</button>
              {localRunChoices.length > 1 && <select aria-label="选择本页草稿" value="" onChange={event => restoreUnsavedRun(event.target.value)}>
                <option value="">其他草稿</option>
                {localRunChoices.map(item => <option key={item.id} value={item.id}>{item.title.slice(0, 20)} · {new Date(item.savedAt).toLocaleTimeString("zh-CN")}</option>)}
              </select>}
            </>}
            {!compactEditor && saveProjectAction}
            {recoveryConflictDraft && <button type="button" className="sbw-clear-empty-cards" onClick={() => downloadRecoveryDraft()}>下载本地未保存稿</button>}
            {recoveryExtraDraft && <button type="button" className="sbw-clear-empty-cards" onClick={() => downloadRecoveryDraft(recoveryExtraDraft)}>下载另一份本地稿</button>}
            {savedRecoveryDrafts.length > 2 && <select aria-label="下载其他本地未保存稿" value="" onChange={event => { const draft = savedRecoveryDrafts.find(item => item.key === event.target.value); if (draft) downloadRecoveryDraft(draft.run); }}><option value="">下载其他本地稿（{savedRecoveryDrafts.length}）</option>{savedRecoveryDrafts.map((draft, index) => <option key={draft.key} value={draft.key}>{index + 1}. {draft.run.title || "未命名项目"}</option>)}</select>}
            {(!compactEditor || hasStoryboardProjectContent(run) || run.cards.length !== 3 || Boolean(confirmedProjectSnapshot)) && <button type="button" className="sbw-clear-empty-cards" onClick={() => startFreshWorkspace(true)} title="清空当前文案、提示词、参考和生成结果，重新开始；历史作品保留"><Trash2 />一键清理</button>}
            {!compactEditor && historyAction}
          </section>
          <section className="sbw-toolbar sbw-global-toolbar" aria-label="分镜工作台全局设置">
            <div className="sbw-toolbar-settings">
              {!compactEditor && <>{imageControls}{videoControls}</>}
              <div className="sbw-mode-group" role="group" aria-label="分镜创作模式" data-testid="storyboard-mode-toggle">
                {!compactEditor && <span className="sbw-mode-label">创作模式</span>}
                <div className="sbw-mode-toggle">
                  <div className="sbi-continuity" role="group" aria-label="分镜生成方式">
                    <button type="button" aria-pressed={referenceDisplayMode === "normal"} disabled={arrangeLocked}
                      title="按每段提示词独立生成分镜图" onClick={() => void changeReferenceDisplayMode("normal")}>普通生成</button>
                    <button type="button" aria-pressed={referenceDisplayMode === "reference"} disabled={arrangeLocked}
                      title="使用参考图和每段提示词生成分镜图" onClick={() => void changeReferenceDisplayMode("reference")}>角色参考</button>
                  </div>
                  {legacyChain && <span className="text-xs text-muted-foreground">历史串联项目 · 选择生成方式可退出</span>}
                  {!legacyChain && run.smartContinuity && <button type="button" className="text-xs text-muted-foreground" disabled={arrangeLocked} onClick={() => patchRun({ smartContinuity: false })}>关闭旧项目的自动衔接</button>}
                </div>
              </div>
              {!compactEditor && billing}
            </div>
            <div className="sbw-toolbar-actions">
              <button type="button" className="sbw-batch-action is-image-batch" onClick={() => void batchImages()} disabled={emptyBatch || Boolean(estimateBlocked) || Boolean(activeImageSelectionIssue && !run.cards.some((card) => card.imageRecoveryReady)) || Boolean(batchMode)} title={emptyBatch ? (missingImage ? "请先填写分段 " + missingImage.order + " 的生图提示词" : "暂无待生成的分镜图") : estimateBlocked || "按当前项目与报价顺序生成所有待处理分镜图"}><ImageIcon />批量生图</button>
              {batchMode === "videos" && unsentVideos > 0 && batchAuthorizationRef.current?.videoQueue
                ? <button type="button" className="sbw-batch-action is-video-batch" onClick={stopRemainingVideos}
                    title={`停止剩余 ${unsentVideos} 段，已提交的任务继续处理，可在各段查看`}><Square />停止后续提交</button>
                : <button type="button" className="sbw-batch-action is-video-batch" onClick={() => void batchVideos()} disabled={Boolean(batchVideoBlockedReason)} aria-describedby={batchVideoBlockedReason ? "sbw-batch-video-blocker" : undefined} title={batchVideoBlockedReason || "使用每段已确认的视频素材按顺序生成视频"}><Film />批量视频</button>}
              <button type="button" className="sbw-toolbar-add-card" title="新增一个独立分段，填写该段的生图和视频提示词；参考图另行选择" disabled={Boolean(batchMode) || visualAssetSaving || run.cards.length >= MAX_CARDS} onClick={() => void addCard()}>
                <Plus />添加分镜
              </button>
              {compactEditor && <span className="sr-only" role="status">当前共 {run.cards.length} 个分段</span>}
            </div>
          </section>
          {compactEditor && run.directorIntake?.phase !== "assets" && (
            <div className="sbi-progress">
              {!promptCount ? <span>在智能体回复下选择「创作工具 → 推送到分镜编排」，或直接填写提示词。</span>
                : <span>{shotCountLabel} · 已出图 {readyImages} · 视频完成 {readyVideos}{working ? ` · 处理中 ${working}` : ""}</span>}
              {!!voiceovers.length && (
                <button type="button" title="按分段顺序复制，用于后期配音" onClick={() => void copyText(voiceovers.join("\n\n"), "旁白")}>
                  复制旁白{voiceovers.length < run.cards.length ? `（${voiceovers.length} 段）` : ""}
                </button>
              )}
              {needsReview && <button type="button" onClick={() =>
                document.getElementById("sbw-card-" + needsReview.id)?.querySelector<HTMLButtonElement>(".sbw-card-details")?.click()
              }>查看分段 {needsReview.order} 的失败原因</button>}
              {promptConflict && !needsReview && (
                <button type="button" title={storyboardVideoPromptViolation(promptConflict.videoPrompt) || undefined} onClick={() => {
                  document.getElementById("sbw-card-" + promptConflict.id)?.querySelector<HTMLTextAreaElement>(".sbw-video-flow textarea")?.focus();
                  setNotice(storyboardVideoPromptViolation(promptConflict.videoPrompt) || "");
                }}>核对分段 {promptConflict.order} 的视频提示词</button>
              )}
              {!!promptCount && !run.imageModelId && imageModelCatalogState === "ready" && <span>请在左侧选择支持当前画幅和参考图的生图模型</span>}
              {!!promptCount && !run.videoModelId && videoModelCatalogState === "ready" && <span>请在左侧选择支持 {run.ratio}、{run.videoDuration} 秒的图生视频模型</span>}
              {!!promptCount && missingImage && !legacyChain && <button type="button" onClick={() =>
                document.getElementById("sbw-card-" + missingImage.id)?.querySelector<HTMLTextAreaElement>(".sbw-image-flow textarea")?.focus()
              }>补充分段 {missingImage.order} 的画面</button>}
              {!!promptCount && !missingImage && missingVideo && <button type="button" onClick={() =>
                document.getElementById("sbw-card-" + missingVideo.id)?.querySelector<HTMLTextAreaElement>(".sbw-video-flow textarea")?.focus()
              }>补充分段 {missingVideo.order} 的视频提示词</button>}
            </div>
          )}

          {batchVideoBlockedReason && <span id="sbw-batch-video-blocker" className="sr-only">{batchVideoBlockedReason}</span>}
          {referenceDisplayMode === "chained" && <section className="sbw-toolbar" aria-label="串联分镜控制" data-testid="storyboard-chain-control">
            <div role="status">{chainStatus === "running" ? "逐段生成中；正在等待当前分镜交付与保存。" : chainStatus === "waiting" ? "请查看首段图片，确认后将自动继续后续分镜。" : "首段确认一次；后续逐段使用首段（多图模型另带上一段）。"}</div>
            <div className="sbw-toolbar-actions">
              {!run.cards[0]?.chainAnchorConfirmation && chainDelivered(run.cards[0]) && <button type="button" className="is-primary" disabled={chainBusyRef.current} onClick={() => void confirmChainAnchor()}>确认并用于后续分镜</button>}
              {(chainStatus === "running" || chainStatus === "waiting") && <button type="button" onClick={() => { chainAuthorizationRef.current = null; setChainStatus("stopped"); setNotice("串联已暂停；当前原任务仍保留，继续前请重新确认剩余费用。"); }}>暂停串联</button>}
            </div>
          </section>}
          {run.draftImportNotice && <section className="sbw-toolbar" role="note" data-testid="storyboard-historical-draft-notice" style={{ whiteSpace: "pre-wrap" }}><strong>历史提示词草稿，请逐段核对</strong><p>{run.draftImportNotice}</p></section>}
          {referenceDisplayMode === "reference" && <section className="sbw-reference-step" aria-label="角色参考">{referenceCreation}</section>}
          {run.directorIntake?.phase === "assets" && <section className="sbw-toolbar" data-testid="director-assets-first-stage" aria-label="三视图完成后继续">
            <div className="sbw-toolbar-settings"><strong>先完成人物、宠物三视图</strong><span>请查看图片，分别点击“使用这张”确认外观、服装和三个视角，再复制续写卡到原智能体对话。已确认 {directorConfirmedSlots?.size || 0} 项。</span></div>
            <div className="sbw-toolbar-actions">{directorLegacySlots.length > 0 && <button type="button" onClick={() => void restoreDirectorOriginalAssets()} disabled={visualAssetGenerating || visualAssetSaving || projectContext !== "ready"}>恢复原生成图</button>}<button type="button" className="is-primary" onClick={() => void copyDirectorResume()} disabled={visualAssetGenerating || visualAssetSaving || projectContext !== "ready"}><ClipboardCopy />复制续写卡</button></div>
          </section>}


          {run.visualAssetPlan?.mode === "selected" && run.visualAssetPlan.assets.length > 0 && <StoryboardAssetSelection plan={run.visualAssetPlan} assetIds={run.visualAssetPlan.defaultAssetIds ?? run.visualAssetPlan.assets.filter(asset => asset.role === "character" || asset.role === "pet").map(asset => asset.id)} disabled={visualAssetSaving || Boolean(batchMode)} onChange={ids => void updateVisualAssetSelection(ids)} />}

          {run.cards.some(card => card.removedFromEditor) && <div className="sbi-progress" role="status">
            <span>已移出 {run.cards.length - editorCards.length} 段 · 任务与作品保留在历史</span>
            {run.cards.filter(card => card.removedFromEditor).map(card => <button key={card.id} id={"sbw-restore-" + card.id} type="button" disabled={imageSettingsLocked && batchMode !== "videos"} onClick={() => {
              patchCard(card.id, { removedFromEditor: undefined });
              setLocateTarget({ cardId: card.id });
            }}>恢复分段 {card.order}</button>)}
          </div>}
          <section className="sbw-shot-grid" data-imported={compactEditor && run.cards.some(card => card.sourceNumber) || undefined} data-segments={run.cards.length} data-video-ratio={run.ratio} aria-label="分段任务卡片">
            {run.directorIntake?.phase !== "assets" && run.cards.map((card, cardIndex) => {
              if (card.removedFromEditor) return null;
              const spokenText = shotNarration(card);
              const confirmingVideoSubmission = isActiveVideoStatus(card.videoStatus) && (videoNeedsRequestReconciliation(card)
                || videoConfirmationTasks.get(storyboardVideoConfirmationKey(userId, run.id, card, card.videoTaskId || "")) === true);
              const activeTask = isActiveVideoStatus(card.videoStatus);
              const needsReceipt = videoNeedsRequestReconciliation(card);
              const postingVideo = needsReceipt && videoSubmissionsRef.current.has(card.id);
              const resumeOnly = activeTask && card.videoMonitoringPaused === true;
              const canManage = canRequestVideoTermination(card);
              const canPauseOnly = card.videoTaskId && !canRemotelyCancelVideoTask(card);
              const preparingSubmission = preparingVideoIds.has(card.id) && !card.videoTaskId && !card.videoClientRequestId;
              const cancellingVideo = cancellingVideos.has(JSON.stringify([userId, run.id, card.id, card.videoClientRequestId, card.videoTaskId]));
              const canWithdraw = card.videoStatus === "queued" && Boolean(card.videoTaskId)
                && card.videoCanCancelQueued === true && !canRemotelyCancelVideoTask(card);
              const delayedVideo = isActiveVideoStatus(card.videoStatus) && !card.videoMonitoringPaused
                && !!card.videoStartedAt && clockNow - card.videoStartedAt >= 180_000;
              const videoBatchActive = batchMode === "videos" && !!batchAuthorizationRef.current?.videoQueue;
              const canRemoveDuringBatch = !legacyChain && videoBatchActive && !visualAssetSaving && !visualAssetGenerating
                && continuousStatus !== "running" && chainStatus !== "running";
              const removeLocked = imageSettingsLocked && !canRemoveDuringBatch;
              const cardMediaBusy = imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus)
                || Boolean(batchMode) || visualAssetSaving || exportingBoardIds.has(card.id) || preparingVideoIds.has(card.id);
              const showVideoMedia = isActiveVideoStatus(card.videoStatus) || (Boolean(card.videoUrl)
                && (!card.imageUrl || (!imageAttemptNeedsResolution(card) && cardMediaViews[run.id + ":" + card.id] !== "image")));
              const imageViewOnly = Boolean(card.imageUrl && card.videoUrl && showVideoMedia);
              const videoViewOnly = Boolean(card.imageUrl && card.videoUrl && !showVideoMedia);
              const offerModelChange = card.videoStatus === "failed" && card.videoRetryable === true
                && !card.videoSameRequestKeyRequired && !videoViewOnly && !cardMediaBusy
                && videoModelCatalogState === "ready" && videoModels.length > 0 && Boolean(activeVideoSelectionIssue);
              const bindingSummary = assetBindingSummaries[cardIndex];
              const shotReview = run.highEnergyDirector && highEnergyShotReview(card,
                run.visualAssetPlan?.mode === "selected" && run.visualAssetPlan.assets.some(asset =>
                  asset.role === "character" && bindingSummary?.boundIds.includes(asset.id)));
              const resolvedPreviousReferenceError = bindingSummary?.complete && !card.imageClientRequestId && !card.imageRequestSnapshot
                && /^参考尚未落实或已失效：/u.test(card.imageError || "");
              const cardVideoInputs = activeVideoModel ? resolveStoryboardAutomaticVideoInputs(activeVideoModel, card) : null;
              const videoRequiresBoardSave = cardVideoInputs?.requiresStoryboardImage && needsStoryboardBoardExport(card);
              const shotPlan = shotPlans.get(card.id)!;
              const imageInputIssue = referenceIssue(card);
              const videoStartIssue = publicModelSelectionNotice(activeVideoSelectionIssue, "视频模型")
                || storyboardCardVideoInputIssue(activeVideoModel, card, run)
                || (videoPromptRequired ? storyboardVideoPromptViolation(card.videoPrompt) : "")
                || (videoRequiresBoardSave ? "生成前将保存并确认当前分镜原图；保存失败不会提交视频。" : "");
              const showVideoStartIssue = Boolean(videoStartIssue);
              const showInlineVideoStartIssue = compactEditor && (videoStartIssue === "请先生成并加载本段分镜图。"
                || (hasHistoryContent(card) && videoStartIssue === "请先粘贴图生视频 Prompt"))
                && !videoViewOnly && !isActiveVideoStatus(card.videoStatus) && !videoNeedsRequestReconciliation(card);
              const viewStatus = cardStatus(card);
              const imageInProgress = card.imageStatus === "running" || card.imageStatus === "queued";
              // A confirmed processing task also blocks resubmission. The retry lock is not a progress signal.
              const imageWaitMeter = <StoryboardWait kind="image" label={"分镜图 " + card.order}
                start={card.imageSubmittedAt} now={clockNow} typical={waitTimings.get("image:" + card.imageModelIdUsed)}
                stage={card.imageRecoveryReady ? "delivering" : !imageInProgress ? "confirming" : card.imageStatus === "queued" ? "queued" : "running"} />;
              const mayStopImage = (imageInProgress || card.imageRetryBlocked) && !card.imageRecoveryReady
                && card.imageStatus !== "done" && !card.imageUrl && !!card.imageClientRequestId && !!deriveStoryboardImageTraceId(card);
              const stoppingImage = closingImages.has(card.imageClientRequestId || "");
              const knownVideoProgress = videoTaskPercent(card.videoStatus, card.videoProgress) ?? undefined;
              const imageErrorText = card.imageError && (resolvedPreviousReferenceError
                ? `上次参考检查未通过；当前引用已落实，可以重新提交。原提示：${card.imageError}` : card.imageError);
              const sizeText = card.imageDeliveryExpectedPixelSize && `${card.imageOutputPolicyVersion === "image_output_policy.v2" ? "本次交付目标：至少 " : "原请求参考尺寸："}${card.imageDeliveryExpectedPixelSize.replace("x", "×")} 像素${card.imageWidth && card.imageHeight ? ` · 实际 ${card.imageWidth}×${card.imageHeight}` : ""}`;
              const hasCardError = Boolean(imageErrorText || card.videoError);
              const boardTextInVideo = /(?:排版[：:]|字高约板宽|同行同基线|英文栏实印文字)/u.test(card.videoPrompt)
                && /(?:图1原句|白带|Frame 1|高光[：:])/iu.test(card.videoPrompt);
              const clipTiming = storyboardClipTiming(run, card, activeVideoModel);
              const boundSeconds = card.videoTaskDuration && (card.videoTaskId || card.videoClientRequestId || card.videoUrl) ? card.videoTaskDuration : undefined;
              const nextClipPrice = effectiveVideoCharge(activeVideoModel, activeVideoResolution, clipTiming.duration);
              const showClipPrice = !boundSeconds && card.videoPrompt.trim() && activeVideoModel?.generationReady && activeVideoModel.priceReady && Number.isFinite(nextClipPrice);
              const reviewMessage = isActiveVideoStatus(card.videoStatus) ? storyboardBillingReview(card.videoBillingState) : "";
              const paymentLabel = videoPaymentLabel(card.videoBillingState, card.videoPriceCharged);
              const paintFeedbackInPreview = compactEditor && !historyPage;
              const previewRatio = showVideoMedia || (paintFeedbackInPreview && card.videoStatus === "failed" && card.videoTaskId)
                ? run.ratio : card.imageRequestSnapshot?.aspectRatio || activeImageRatio;
              return (
              <article
                key={card.id}
                id={"sbw-card-" + card.id}
                data-sbw-card-id={card.id}
                className="sbw-shot-card"
                data-added-segment={addedCardId === card.id ? "" : undefined}
                data-testid={generalScriptImportedRunId === run.id && card.order === 1 ? "general-script-imported-card" : undefined}
                data-card-state={viewStatus.status}
                data-narration-chars={narrationCharacterCount(card.narration || inferStoryboardNarration(card.label))}
              >
                <header className="sbw-card-header">

                <div className="sbw-card-title"><strong>分段 {card.order}{card.sourceNumber && card.sourceNumber !== card.order ? ` · 原文段 ${card.sourceNumber}` : ""}</strong><span title={boundSeconds ? "原任务时长" : clipTiming.matched ? "按本段视频提示词识别" : "当前生成时长"}>{activeVideoModel?.generationReady === false && !boundSeconds ? "" : (boundSeconds ?? clipTiming.duration) + " 秒"}{showClipPrice ? " · ¥" + nextClipPrice.toFixed(2) : ""}</span></div>
                  <Dialog>
                    <DialogTrigger asChild>
                      <button type="button" className="sbw-card-details" data-error={hasCardError || undefined}
                        aria-label={`分段${card.order}任务详情`} title={compactEditor ? "展开编辑生图和视频提示词，查看任务详情" : "任务详情"}>
                        {confirmingVideoSubmission ? "正在确认结果" : viewStatus.status === "idle" ? (compactEditor ? "展开" : "详情") : viewStatus.label} ›
                      </button>
                    </DialogTrigger>
                    <DialogContent className={compactEditor ? "sbi-review max-h-[86vh] overflow-auto sm:max-w-3xl" : "max-h-[75vh] overflow-auto"}>
                      <DialogHeader><DialogTitle>分段 {card.order} · {compactEditor ? "提示词与任务详情" : "任务详情"}</DialogTitle>
                        <DialogDescription>{confirmingVideoSubmission ? "正在确认结果" : viewStatus.label}</DialogDescription></DialogHeader>
                      {spokenText && <section className="sbi-voiceover">
                        <h3>口播原文</h3><p>{spokenText}</p>
                      </section>}
                      {imageErrorText && <p>生图 · {imageErrorText.replace(/^\[INSUFFICIENT_BALANCE\]\s*/u, "")}</p>}
                      {card.videoError && <p>视频 · {card.videoError}</p>}
                      {card.videoBillingState && <p>视频费用 · {paymentLabel}</p>}
                      {sizeText && <p>{sizeText}</p>}
                      {card.imageReferenceState === "stale" && <p>参考已更新，当前媒体使用了先前的参考图。</p>}
                      {isImageValidationPending(card) && <p>正在验证分镜图，完成后可以生成视频。</p>}
                      {cardVideoInputs && <p>{cardVideoInputs.requiresStoryboardImage ? "视频使用当前分镜图" : "视频使用当前提示词"}{activeVideoModel?.firstFrameRatioPolicy === "adaptive" && cardVideoInputs.input.imageUrl ? " · 比例跟随首帧" : ""}</p>}
                      {showVideoStartIssue && !showInlineVideoStartIssue && !videoViewOnly && !isActiveVideoStatus(card.videoStatus) && !videoNeedsRequestReconciliation(card) && <p role="status">{videoStartIssue}</p>}
                      {isUnavailableCompletedStoryboardImage(card) ? (
                        <button type="button" className="sbw-abandon-attempt" disabled={Boolean(batchMode) || visualAssetSaving || run.cards.length >= MAX_CARDS} onClick={() => copyCompletedImageToNewCard(card.id)}>新建分镜重新生成</button>
                      ) : mayStopImage && !card.imageWaitStopped && <button type="button" className="sbw-abandon-attempt" disabled={stoppingImage} onClick={() => void abandonImageAttempt(card)}>停止等待</button>}
                      {compactEditor && (
                        <fieldset disabled={navigating || visualAssetSaving || Boolean(batchMode) || continuousStatus === "running" || chainStatus === "running"}>
                          <label>生图提示词
                            <textarea value={card.imagePrompt} readOnly={imageAttemptNeedsResolution(card)}
                              placeholder="写下这一段的画面…" onChange={event => patchCard(card.id, { imagePrompt: event.target.value })} />
                          </label>
                          <label>视频提示词
                            <textarea value={card.videoPrompt} readOnly={isActiveVideoStatus(card.videoStatus)}
                              placeholder="描述动作、镜头运动和节奏…" onChange={event => patchCard(card.id, { videoPrompt: event.target.value })} />
                          </label>
                          <p>修改会同步到当前分镜，关闭后可继续编辑。</p>
                        </fieldset>
                      )}
                    </DialogContent>
                  </Dialog>
                  <button type="button" className="sbw-icon-button sbw-delete-card" aria-label={`删除分段 ${card.order}`} title={removeLocked ? "批次或参考图处理中，完成后可移除" : `从工作台移除分段 ${card.order}`} disabled={removeLocked || (legacyChain && (run.cards.length === 1 || imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus)))} onClick={() => {
                    const inFlight = imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus)
                      || imageSubmissionsRef.current.has(card.id) || videoSubmissionsRef.current.has(card.id);
                    const batch = batchAuthorizationRef.current;
                    const pendingInBatch = batch?.kind === "videos" && batch.videoQueue && batch.inputs.has(card.id)
                      && !batch.videoQueue.dispatched.has(card.id);
                    if (!legacyChain && (inFlight || videoBatchActive || working || card.videoTaskId || card.videoClientRequestId
                      || editorCards.length === 1 || run.cards.some(c => c.removedFromEditor))) {
                      if (pendingInBatch) {
                        if (!window.confirm("这段还未发出。移除它将停止本批后续提交，已提交的任务继续处理。之后可以恢复本段。")) return;
                        stopRemainingVideos();
                      } else if (inFlight && !window.confirm("从当前工作台移除本段？原任务会继续处理，交付后仍可能计费。可在历史中查看，或随时恢复分段。")) return;
                      // Keep the original card ID, ordinal and receipt until late results have arrived.
                      patchCard(card.id, { removedFromEditor: true });
                      return;
                    }
                    if (compactEditor && !working && !legacyChain && !imageSubmissionsRef.current.size && !videoSubmissionsRef.current.size) {
                      setRemovedShot({ projectId: run.id, userId, card, rest: run.cards.filter(item => item.id !== card.id).map(item => item.id) });
                    }
                    removeCard(card.id);
                  }}><X /></button>
                </header>

                {isActiveVideoStatus(card.videoStatus) && (canWithdraw || delayedVideo || (postingVideo)) &&
                  <div className="sbw-attempt-message sbw-video-recovery" role="status">
                    <span>{canWithdraw ? "仍在排队，发出前可申请撤回。" : delayedVideo
                      ? "等待时间较长。可以停止本页等待，稍后查原单。请勿重复提交。"
                      : "正在确认提交。若已发出，仍可能生成和计费。"}</span>
                    {(canWithdraw || (postingVideo)) &&
                      <button type="button" className="sbw-abandon-attempt" disabled={cancellingVideo} onClick={() => void requestVideoStop(card)}>
                        {cancellingVideo ? "正在核对…" : canWithdraw ? "取消排队" : "尝试撤回"}
                      </button>}
                  </div>}
                {card.videoStatus === "cancelled" && <div className="sbw-attempt-message" role="status">
                  <strong>{paymentLabel}</strong> · {card.videoStatusDetail || "本次任务已终止，可确认报价后重新生成。"}
                </div>}
                {card.videoStatus === "failed" && card.videoError && <div className="sbw-attempt-message" role="status">
                  <strong>{paymentLabel}</strong> · {card.videoError}
                </div>}
                {compactEditor && spokenText && <div className="sbi-card-script" title={spokenText}>
                  <span>口播</span><p>{spokenText}</p>
                </div>}
                {(card.sceneId || card.sceneZone || card.camera) && <div className="sbw-scene-context" aria-label={`分段${card.order}场景引用`}>
                  <span>场景</span><strong>{card.sceneId || "未指定"}</strong>
                  {card.sceneZone && <><span>区域</span><strong>{card.sceneZone}</strong></>}
                  {card.camera && <><span>机位</span><strong>{card.camera}</strong></>}
                  {card.capabilityGaps?.length ? <em title={card.capabilityGaps.join("；")}>待补覆盖</em> : null}
                </div>}
                {run.visualAssetPlan?.mode === "selected" && run.visualAssetPlan.assets.length > 0 && <StoryboardAssetSelection plan={run.visualAssetPlan} assetIds={card.visualAssetSelectionMode === "project" ? (run.visualAssetPlan.defaultAssetIds ?? run.visualAssetPlan.assets.filter(asset => asset.role === "character" || asset.role === "pet").map(asset => asset.id)) : (card.visualAssetRefs || []).map(ref => ref.assetId)} mode={card.visualAssetSelectionMode} segmentNumber={card.order} referenceCount={bindingSummary?.complete ? plannedImageReferences(run, card) : bindingSummary?.boundIds.length || 0} disabled={visualAssetSaving || imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus) || Boolean(batchMode)} onChange={(ids, mode) => void updateVisualAssetSelection(ids, card.id, mode)} />}
                {shotReview && <p role="note" className="sbw-note" data-testid="high-energy-shot-review">{shotReview}</p>}
                <div className="sbw-generation-stack">
                  <section className="sbw-flow-section sbw-image-flow">
                    <div className="sbw-stage-label sbw-prompt-stage-label">
                      <strong>生图提示词</strong>
                      {run.smartContinuity && !legacyChain && card.order > 1 && (
                        <select className="sbw-shot-link" data-blocked={shotPlan.blocked || undefined}
                          aria-label={`分段${card.order}分镜衔接`} title={shotPlan.reason}
                          value={card.continuityChoice || "auto"} disabled={arrangeLocked || cardMediaBusy}
                          onChange={event => patchCard(card.id, { continuityChoice: event.target.value as ShotContinuity })}>
                          <option value="auto">自动 · {planShot(run, card.id, referenceLimit, plannedImageReferences(run, card), true).label}</option>
                          <option value="previous">{shotPlan.blocked ? "承接上段 · 缺参考位" : "承接上段"}</option>
                          <option value="cut">独立构图</option>
                        </select>
                      )}
                      <button type="button" className="sbw-prompt-paste" title="粘贴生图提示词" aria-label={`粘贴分段${card.order}生图提示词`} disabled={imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus) || Boolean(batchMode) || preparingVideoIds.has(card.id)} onClick={() => void pastePrompt(card.id, "imagePrompt", `分段${card.order}生图提示词`)}><ClipboardPaste /></button>
                    </div>
                    <div className="sbw-flow-prompt">
                      <textarea aria-label={`分段${card.order}生图提示词`} rows={6} disabled={imageAttemptNeedsResolution(card)} value={card.imagePrompt} onChange={(event) => patchCard(card.id, { imagePrompt: event.target.value })} placeholder="写下这一段的画面…" />
                    </div>

                    <div className="sbw-zone-title"><strong className="sbw-zone-title-main">{showVideoMedia ? <Film size={15} /> : <ImageIcon size={15} />}{showVideoMedia ? "媒体结果" : "分镜图"}</strong><span title={!showVideoMedia && hasValidatedImage(card) ? `已验证 ${card.imageWidth && card.imageHeight ? `${card.imageWidth}×${card.imageHeight}` : ""} ${needsStoryboardBoardExport(card) ? "· 保存后用于视频" : "并自动绑定"}${card.imageModelNameUsed ? ` · ${card.imageModelNameUsed}` : ""}` : undefined}>{showVideoMedia ? (card.videoStatus === "done" ? `已完成 · ${submittedVideoTaskLabel(card)}` : submittedVideoTaskLabel(card)) : storyboardImageRatioIssue(card, activeImageRatio, run.ratio, activeVideoModel) || (hasValidatedImage(card) ? `${needsStoryboardBoardExport(card) ? "需保存原图" : "已绑定"}${card.imageWidth && card.imageHeight ? ` · ${card.imageWidth}×${card.imageHeight}` : ""}` : isImageValidationPending(card) ? "正在加载/验证" : "")}</span>{showInlineVideoStartIssue && <span className="sbw-inline-video-prerequisite" role="status" title={videoStartIssue} aria-label={videoStartIssue}>{videoStartIssue === "请先生成并加载本段分镜图。" ? "待生成分镜图" : "待填写视频提示词"}</span>}</div>
                    <div
                      data-empty={card.imageStatus === "idle" && !card.imageUrl && !showVideoMedia && !hasCardError || undefined}
                      className={`sbw-shared-media-frame sbw-ratio-frame ${showVideoMedia ? "is-video" : card.imageUrl ? "has-result" : "is-placeholder"} ${previewRatio === "9:16" ? "is-portrait" : ""}`}
                      data-preview-ratio={previewRatio}
                      style={{ aspectRatio: previewRatio.replace(":", " / ") }}
                      data-media-mode={showVideoMedia ? "video" : "image"}
                      data-media-phase={showVideoMedia ? card.videoStatus : card.imageStatus}
                    >
                      {showVideoMedia ? (
                        card.videoUrl ? (
                          <TicketedVideo url={card.videoUrl} taskId={card.videoTaskId} token={token} poster={card.imageUrl} onExpand={(url, currentTime) => setPreviewMedia({ url, type: "video", poster: card.imageUrl, taskId: card.videoTaskId, token, currentTime, saveVideo: card.videoTaskId ? () => openVideoDownload(card) : undefined })} />
                        ) : isActiveVideoStatus(card.videoStatus) ? (
                          <div className="sbw-loading-state sbw-realtime-state">
                            {!card.videoMonitoringPaused && !confirmingVideoSubmission && !paintFeedbackInPreview && <Loader2 className="animate-spin" />}
                            {videoNeedsRequestReconciliation(card) && !card.videoMonitoringPaused && !videoSubmissionsRef.current.has(card.id) &&
                              <button type="button" className="sbw-abandon-attempt" onClick={() => patchCard(card.id, {
                                videoMonitoringPaused: true, videoStatusDetail: "已停止等待。上游仍可能受理和计费，原请求已保留。可单次查原单。",
                              }, undefined, current => current.id === run.id && current.cards.some(item => item.id === card.id &&
                                item.videoClientRequestId === card.videoClientRequestId && videoNeedsRequestReconciliation(item)))}>
                                停止等待
                              </button>}
                            <strong>{reviewMessage ? "账单待确认" : card.videoMonitoringPaused ? "已暂停查询" : confirmingVideoSubmission ? "正在确认结果" : card.videoLifecycle?.headline || statusText(card.videoStatus)}</strong>
                            <small>{submittedVideoTaskLabel(card)}</small>
                            {confirmingVideoSubmission && !card.videoMonitoringPaused && !reviewMessage &&
                              <StoryboardWait kind="video" label={submittedVideoTaskLabel(card)} now={clockNow}
                                start={card.videoStartedAt} stage="confirming" />}
                            {card.videoMonitoringPaused ? <small>{reviewMessage || card.videoStatusDetail || "原任务保留，恢复查询不会重新提交。"}</small> : !confirmingVideoSubmission && <>
                            <span className="sbw-stage-detail">{card.videoLifecycle?.detail || card.videoStatusDetail || "正在等待上游首次状态回报"}</span>
                            <StoryboardWait kind="video" label={submittedVideoTaskLabel(card)} now={clockNow}
                              start={card.videoStartedAt} reported={knownVideoProgress}
                              stage={card.videoStatus === "queued" ? "queued" : cardVideoStageIndex(card) === 2 ? "delivering" : "running"}
                              typical={waitTimings.get("video:" + card.videoTaskModelId + ":" + card.videoTaskDuration)} />
                            <ol className="sbw-video-stage-steps" aria-label={`${submittedVideoTaskLabel(card)}处理阶段`}>
                              {VIDEO_DELIVERY_STAGES.map((label, index) => {
                                const activeStage = cardVideoStageIndex(card);
                                return <li key={label} className={index < activeStage ? "is-done" : index === activeStage ? "is-current" : ""} aria-current={index === activeStage ? "step" : undefined}><span>{index + 1}</span><small>{label}</small></li>;
                              })}
                            </ol>
                            <small>{formatLastChecked(card.videoLastCheckedAt, clockNow)}</small>
                            </>}
                          </div>
                        ) : (
                          <div className="sbw-empty-state"><Film /><span>视频结果待确认</span></div>
                        )
                      ) : card.imageUrl ? (
                        <StoryboardFrameImage key={card.imageUrl} original={card.imageUrl} order={card.order}
                          sourcePrompt={card.imageRequestSnapshot?.prompt} recordId={card.imageRecordId} token={token || ""} onPreview={setPreviewMedia} />
                      ) : mayStopImage ? (
                        <div className="sbw-loading-state sbw-image-wait" role="status">
                          <strong>{stoppingImage ? "正在核对原单" : card.imageWaitStopped ? "已暂停查看 · 原单保留" : card.imageStatus === "queued" ? "生图排队中" : imageInProgress ? "正在生成分镜图" : "正在核对图片结果"}</strong>
                          {card.imageWaitStopped
                            ? <small>{card.imageError || "上游可能继续处理，查原单不会重新提交"}</small>
                            : !stoppingImage && <>{imageWaitMeter}
                              {!imageInProgress && card.imageError && <small>{card.imageError}</small>}
                              <small>最多自动等待 15 分钟</small></>}
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            {!imageSubmissionsRef.current.has(card.id) && <button type="button" className="sbw-abandon-attempt"
                              disabled={stoppingImage || !card.imageClientRequestId} onClick={() => {
                                if (card.imageWaitStopped) patchCard(card.id, { imageWaitStopped: false });
                                setImageCheckEpoch(n => n + 1);
                                setNotice("正在查询分段" + card.order + "的原始请求");
                              }}>{card.imageWaitStopped ? "查原单" : "刷新状态"}</button>}
                            {!card.imageWaitStopped && <button type="button" className="sbw-abandon-attempt" disabled={stoppingImage}
                              onClick={() => void abandonImageAttempt(card)}>停止等待</button>}
                          </div>
                        </div>
                      ) : imageInProgress ? paintFeedbackInPreview ? (
                        <div className="sbw-loading-state sbw-image-wait" role="status">
                          <strong>{card.imageRecoveryReady ? "正在保存分镜图" : card.imageStatus === "queued" ? "生图排队中" : "正在生成分镜图"}</strong>
                          {imageWaitMeter}
                        </div>
                      ) : (
                        <div className="sbw-loading-state"><Loader2 className="animate-spin" /><strong>{statusText(card.imageStatus)}</strong>{imageWaitMeter}</div>
                      ) : (
                        <div className="sbw-empty-state"><ImageIcon /><span style={{ maxWidth: "90%", lineHeight: 1.5, overflowWrap: "anywhere", textAlign: "center" }}>{storyboardImageUnavailablePresentation(card)?.label || (isUnavailableCompletedInlineImage(card) ? "已完成·临时图片不可恢复" : card.imageStatus === "failed" && paintFeedbackInPreview
                          ? (imageErrorText || "生图失败，可单独重试").replace(/^\[[A-Z_]+\]\s*/u, "").slice(0, 90)
                          : hasCardError && paintFeedbackInPreview ? "分镜结果待处理" : "尚未生成")}</span></div>
                      )}
                    </div>
                    <div className="sbw-media-actions">
                      <button type="button" title="复制生图 Prompt" onClick={() => copyText(card.imagePrompt, `分段${card.order}生图 Prompt`)}><ClipboardCopy /></button>
                      {card.imageUrl && <button type="button" title="下载故事板" onClick={() => void downloadStoryboardImage(card)}><Download /></button>}
                      {card.videoUrl && <button type="button" title="复制视频 Prompt" onClick={() => copyText(card.videoPrompt, `分段${card.order}视频 Prompt`)}><ClipboardCopy /></button>}
                      {card.videoUrl && <button type="button" title="视频另存为" aria-label="视频另存为" disabled={!card.videoTaskId} onClick={() => void openVideoDownload(card)}><Download /></button>}
                      {needsStoryboardBoardExport(card) && <button type="button" className="sbw-board-export" disabled={exportingBoardIds.has(card.id) || !hasValidatedImage(card) || isActiveVideoStatus(card.videoStatus)} onClick={() => void saveBoardForVideo(card.id)}>{exportingBoardIds.has(card.id) ? "正在保存…" : "保存并用于视频"}</button>}
                      <button
                        type="button"
                        className="is-command is-image-command"
                        aria-busy={imageInProgress || card.imageRecoveryReady || undefined}
                        title={isUnavailableCompletedStoryboardImage(card) ? storyboardImageUnavailablePresentation(card)?.message : imageViewOnly ? "查看已有图片，不会生成或扣费" : isActiveVideoStatus(card.videoStatus)
                          ? "请先终止本分段的视频任务"
                          : isUnavailableCompletedInlineImage(card)
                            ? "图片已完成，临时图片不可恢复，已禁止重复提交"
                          : card.imageRetryBlocked
                            ? "原结果待确认，已禁止重复提交"
                            : card.imageRecoveryReady
                              ? "图片已生成，系统正在自动保存和展示"
                              : activeImageSelectionIssue
                                ? publicModelSelectionNotice(activeImageSelectionIssue, "生图模型")
                              : batchMode && card.imageStatus !== "done"
                                ? "当前卡片正在批量流程中"
                                : imageInputIssue || (card.imageStatus === "done" ? "使用当前所选生图模型重新生成" : "生成故事板图片")}
                        disabled={isUnavailableCompletedStoryboardImage(card) ? cardMediaBusy || card.imageMediaState === "expired" || !card.imageRef : imageViewOnly ? cardMediaBusy : card.imageRetryBlocked
                          || card.imageRecoveryReady
                          || (!card.imageRecoveryReady && (Boolean(activeImageSelectionIssue || imageInputIssue) || !card.imagePrompt.trim()))
                          || card.imageStatus === "running"
                          || card.imageStatus === "queued"
                          || Boolean(batchMode && card.imageStatus !== "done")}
                        onClick={() => { if (isUnavailableCompletedStoryboardImage(card)) { setNotice(`正在重新读取分段${card.order}已生成的分镜图，请稍候`); retryCompletedImageRead(card); return; } if (!switchExistingCardMedia(card, "image", showVideoMedia ? "video" : "image")) void generateImage(card.id); }}
                      >
                        {card.imageStatus === "running" || card.imageStatus === "queued" ? <Loader2 className="animate-spin" /> : card.imageStatus === "done" || card.imageStatus === "failed" ? <RotateCcw /> : <Sparkles />}
                        {isUnavailableCompletedStoryboardImage(card) ? storyboardImageUnavailablePresentation(card)?.actionLabel : imageViewOnly ? "查看图片" : card.imageStatus === "running" || card.imageStatus === "queued"
                          ? statusText(card.imageStatus)
                          : isUnavailableCompletedInlineImage(card)
                            ? "图片不可恢复"
                          : card.imageRetryBlocked
                            ? "结果待确认"
                            : card.imageRecoveryReady
                              ? "正在保存结果"
                              : card.imageStatus === "done" ? "重新生成图片" : card.imageStatus === "failed" ? "重试生图" : "生成图片"}
                      </button>
                      {card.videoStatus === "failed" && card.videoRetryable !== true && !videoViewOnly && card.videoTaskId && card.videoTaskModelId ? (
                        <button type="button" className="is-command is-video-command" disabled={cardMediaBusy}
                          title="只查询原视频的结果与费用，不会重新提交"
                          onClick={() => { if (card.videoTaskId && card.videoTaskModelId) {
                            setNotice(`正在核对分段${card.order}的原视频任务`);
                            void startPolling(card.id, card.videoTaskId, card.videoTaskModelId, true);
                          } }}>
                          <RefreshCw />查原单
                        </button>
                      ) : offerModelChange ? (
                        <button type="button" className="is-command is-video-command" onClick={focusVideoPicker}
                          title="原型号当前无法提交，前往模型列表手动选择，不会生成或扣费">
                          <Film />改选模型
                        </button>
                      ) : <button
                        type="button"
                        className={`is-command is-video-command ${activeTask && canManage ? "is-stop-command" : ""}`}
                         aria-busy={preparingVideoIds.has(card.id) || undefined}
                         title={videoViewOnly ? "查看已有视频，不会生成或扣费" : needsReceipt ? "查询原请求号；只恢复既有任务状态，不会自动重复提交" : activeTask ? `${submittedVideoTaskLabel(card)} · ${canManage ? "管理视频任务" : "缺少可核验请求编号"}` : card.videoStatus === "failed" && card.videoRetryable !== true ? "原任务或费用尚未确认，请先刷新历史状态" : videoStartIssue || (batchMode && card.videoStatus !== "done" ? "当前卡片正在批量流程中" : card.videoStatus === "done" ? "使用当前所选视频模型重新生成" : "生成视频")}
                         disabled={preparingSubmission || cancellingVideo || (postingVideo) || (videoViewOnly ? cardMediaBusy : activeTask ? (needsReceipt ? false : !canManage) : (Boolean(activeVideoSelectionIssue) || Boolean(storyboardCardVideoInputIssue(activeVideoModel, card, run)) || exportingBoardIds.has(card.id) || Boolean(batchMode && card.videoStatus !== "done")))}
                        onClick={() => { if (switchExistingCardMedia(card, "video", showVideoMedia ? "video" : "image")) return; void (needsReceipt ? reconcileVideoRequest(card.id, "manual") : resumeOnly ? resumeVideoMonitoring(card.id) : activeTask ? (canPauseOnly ? pauseVideoMonitoring(card.id) : requestVideoStop(card)) : prepareAndGenerateVideo(card.id)); }}
                      >
                        {needsReceipt || resumeOnly ? <RefreshCw /> : activeTask ? (canManage ? <Square /> : <Loader2 className="animate-spin" />) : card.videoStatus === "done" || card.videoStatus === "failed" || card.videoStatus === "cancelled" ? <RotateCcw /> : <Film />}
                        {cancellingVideo ? "正在核对…" : preparingSubmission ? "正在准备视频…" : postingVideo ? "提交确认中" : videoViewOnly ? "查看视频" : needsReceipt ? "查原单" : resumeOnly ? (reviewMessage ? "刷新账单状态" : "恢复查询") : activeTask ? (canManage ? (canPauseOnly ? "停止等待" : "终止生成") : confirmingVideoSubmission ? "确认中" : "生成中") : videoRequiresBoardSave ? "保存分镜并生成视频" : card.videoStatus === "done" || card.videoStatus === "cancelled" ? "重新生成视频" : card.videoStatus === "failed" ? card.videoRetryable === true ? "重试视频" : "状态待确认" : "生成视频"}
                      </button>}
                    </div>
                  </section>

                  <section id={`sbw-video-flow-${card.id}`} ref={(element) => { videoSectionsRef.current[card.id] = element; }} className={`sbw-flow-section sbw-video-flow ${storyboardCardVideoInputIssue(activeVideoModel, card, run) ? "is-locked" : ""} ${card.videoUrl ? "has-result" : ""} is-expanded`}>
                    <div className="sbw-stage-label sbw-prompt-stage-label">
                      <strong>视频提示词</strong>
                      <button type="button" className="sbw-prompt-paste" title="粘贴视频提示词" aria-label={`粘贴分段${card.order}视频提示词`} disabled={imageAttemptNeedsResolution(card) || isActiveVideoStatus(card.videoStatus) || Boolean(batchMode) || preparingVideoIds.has(card.id)} onClick={() => void pastePrompt(card.id, "videoPrompt", `分段${card.order}视频提示词`)}><ClipboardPaste /></button>
                    </div>
                    <div className="sbw-flow-prompt">
                      <textarea aria-label={`分段${card.order}视频提示词`} rows={6} disabled={card.videoStatus === "running" || card.videoStatus === "queued"} value={card.videoPrompt} onChange={(event) => patchCard(card.id, { videoPrompt: event.target.value })} placeholder="描述动作、镜头运动和节奏…" />
                    </div>
                    {boardTextInVideo && <p className="sbw-attempt-message" role="status">视频词里有分镜排版说明，可能会播放整张四宫格。请核对是否粘贴了生图词，视频词应写逐秒动作。</p>}
                    {!!clipTiming.mismatch && !boundSeconds && activeVideoModel && card.directorExecution?.sourceVideoPrompt !== card.videoPrompt && <p className="sbw-attempt-message" role="status">当前型号不支持 {clipTiming.mismatch} 秒，将使用 {clipTiming.duration} 秒。可更换型号。</p>}
                    <div className="sbw-media-actions">
                      <button type="button" className="sbw-board-export" aria-label={`将分段${card.order}送入视频草稿`}
                        disabled={Boolean(batchMode) || navigating || (!card.videoPrompt.trim() && !storyboardVideoHandoffImage(card))}
                        onClick={() => openVideoDraftWithStoryboard(card.id)}>
                        <Film aria-hidden="true" />送入视频草稿
                      </button>
                    </div>
                    {isAutodlH3LifecycleTaskId(card.videoTaskId) && (
                      <div
                        className={`sbw-h3-lifecycle is-${card.videoLifecycle?.tone || "warning"}`}
                        role="status"
                        aria-live="polite"
                        data-task-state={card.videoLifecycle?.taskState || "unavailable"}
                        data-instance-state={card.videoLifecycle?.instanceState || "unavailable"}
                      >
                        <div><strong>自租 H3 全链路</strong><span>{card.videoLifecycle?.headline || (card.videoLifecycleError ? "实时状态暂时不可用" : "正在读取全链路状态")}</span></div>
                        {card.videoLifecycle ? (
                          <small>任务：{card.videoLifecycle.taskLabel} · 主机：{card.videoLifecycle.instanceLabel}</small>
                        ) : (
                          <small>{card.videoLifecycleError || "正在核对任务、实例、网关与关机状态"}</small>
                        )}
                      </div>
                    )}
                  </section>
                </div>
              </article>
            )})}
            {/* Keep the real cards, save snapshot, billing and batch counters untouched on history open. */}
            {compactEditor && !historyPage && run.directorIntake?.phase !== "assets" && editorCards.length > 0 &&
              ([1, 2] as const).map(count => {
                const order = run.cards.length + count;
                if (editorCards.length + count > DEFAULT_STORYBOARD_CARD_COUNT || order > MAX_CARDS) return null;
                const disabled = Boolean(batchMode) || navigating || visualAssetSaving;
                const title = count === 2 ? "同时补齐前一个空白分段" : "添加分镜";
                return <article className="sbw-vacant-shot" key={"slot-" + order} aria-label={"空白分段 " + order}>
                  <header><strong>分段 {order}</strong><span>待添加</span></header>
                  {(["image", "video"] as const).map(field => {
                    const label = field === "image" ? "生图提示词" : "视频提示词";
                    return <button type="button" key={field} title={title} disabled={disabled}
                      aria-label={"添加至分段" + order + "并填写" + label}
                      onClick={() => void addCard({ count, field })}>
                      <strong>{label}</strong>
                      <span>{field === "image" ? "写下这一段的画面…" : "描述动作、镜头运动和节奏…"}</span>
                    </button>;
                  })}
                  <button className="sbw-slot-add" type="button" title={title} disabled={disabled}
                    onClick={() => void addCard({ count, field: "image" })}>
                    <Plus aria-hidden size={20} />{count === 2 ? "添加分段 " + (order - 1) + "、" + order : "添加分段 " + order}
                  </button>
                </article>;
              })}
          </section>

        </div>
      </main></fieldset>
      </StoryboardEditorViewport>
      </div>

      {!historyPage && canUndoRemoval && removedShot ? (
        <div className="sbw-notice" role="status">已删除分段 {removedShot.card.order}
          <button type="button" className="pointer-events-auto px-2 font-medium underline" onClick={undoRemoval}>撤销</button>
        </div>
      ) : !historyPage && (notice || batchMode) && <div className="sbw-notice" role="status">{batchMode && <Loader2 className="animate-spin" />}{notice}</div>}

      {historyNavigationIssue && <div className="sbw-notice" role="alert">
        <span>页面切换较慢，当前工作内容仍保留。</span>
        <button type="button" onClick={() => setHistoryOpen(historyNavigationIssue.open)}>重试切换</button>
      </div>}
      {!historyPage && <StoryboardHistoryDrawer
        open={drawerOpen} onClose={() => { setDrawerOpen(false); setHistoryIntent(undefined); }}
        initialIntent={historyIntent} onConsumeIntent={() => setHistoryIntent(undefined)}
        quote={quoteHistory} onGenerate={submitHistory} feedback={historyFeedback ? notice : ""}
        videoRequirements={(projectId, modelId) => {
          const model = run.id === projectId ? activeVideoModel : videoModels.find(item => item.id === modelId);
          return model ? { image: resolveStoryboardAutomaticVideoInputs(model, {}).requiresStoryboardImage,
            prompt: model.supportsPrompt !== false } : undefined;
        }}
        saved={storyboardProjectSnapshotMatches(run, confirmedProjectSnapshot)}
        current={run} includeCurrent={hasStoryboardProjectContent(run) || hasSubmittedWork(run)}
        projects={cloud.projects} loading={cloud.loading} nextOffset={cloud.nextOffset} refresh={cloud.refresh} refreshShotStatus={cloud.refreshShotStatus}
        error={visualAssetError || cloud.listError} blocked={arrangeLocked || historySubmitting || exportingBoardIds.size > 0 || preparingVideoIds.size > 0}
        access={historyAccess}
        onArchive={() => {
          explicitHistorySelectionRef.current = true;
          setDrawerOpen(false);
          setHistoryOpen(true);
        }}
        onLocate={(projectId, cardId, intent) => {
          const current = runRef.current;
          if (current.id === projectId) {
            setDrawerOpen(false);
            setLocateTarget(cardId ? { cardId } : "project");
            return;
          }
          if (handoffImportBlocked || navigationRef.current) return;
          const saveProject = !storyboardProjectSnapshotMatches(current, confirmedProjectSnapshot)
            && (confirmedProjectSnapshot.startsWith(current.id + ":") || hasStoryboardProjectContent(current) || hasSubmittedWork(current));
          if (saveProject && !window.confirm("先保存当前编辑，再打开所选项目？")) return;
          setVisualAssetError("");
          const params = new URLSearchParams({ projectId });
          if (intent) {
            params.set("historyAction", intent.kind);
            if (intent.cardId) params.set("historyTarget", intent.cardId);
          } else if (cardId) params.set("historyCard", cardId);
          else params.set("historyFocus", "project");
          void leaveAssetProject("/storyboard-workbench?" + params.toString(), { saveProject });
        }}
      />}
      {historyOpen && <MediaHistoryWorkspace
        workspaceCategory="storyboard-workbench"
        onBack={() => setHistoryOpen(false)}
        recoveryContent={<>
            {videoHistoryLoading && <p role="status">正在同步分镜任务状态…</p>}
            {videoHistoryError && <p role="alert">{videoHistoryError}。<button type="button" onClick={() => void loadVideoHistory()}>重试同步</button></p>}
            <section className="sbw-history-list" aria-label="分镜生图失败记录">
              <div className="flex items-center justify-between gap-2">
                <div><strong>生图失败记录</strong><p>仅显示明确失败且已保存的原参数；载入不会自动生成</p></div>
                <button type="button" disabled={imageFailureHistoryLoading} onClick={() => void loadStoryboardImageFailureHistory(1)}>{imageFailureHistoryLoading ? "读取中…" : "刷新"}</button>
              </div>
              {imageFailureHistoryError && <p role="alert">{imageFailureHistoryError}</p>}
              {imageFailureHistory.map((record) => (
                <article key={record.id} data-storyboard-image-failure-id={record.id}>
                  <div><strong>{new Date(record.createdAt).toLocaleString("zh-CN")} · {record.modelName}</strong><span>{record.aspectRatio} · {record.resolution}</span></div>
                  <p>{record.prompt}</p>
                  <p>{record.error.message} · 原报价 ¥{record.quotedPriceYuan.toFixed(2)} · {record.billing.state === "charged"
                    ? `已扣 ¥${Number(record.billing.chargedAmount || 0).toFixed(2)}`
                    : record.billing.state === "unknown" ? "费用待确认" : "未扣费"}</p>
                  {record.retryBlockReason && <p role="alert">{record.retryBlockReason}</p>}
                  <div className="sbw-history-actions"><button type="button" disabled={!record.canLoadForRetry} onClick={() => prepareStoryboardImageFailureRetry(record)}>{record.canLoadForRetry ? "载入参数" : "等待费用确认"}</button></div>
                </article>
              ))}
              {!imageFailureHistoryLoading && !imageFailureHistoryError && !imageFailureHistory.length && <p>暂无明确失败的分镜生图记录。</p>}
              {imageFailureHistoryNextPage !== null && <button type="button" disabled={imageFailureHistoryLoading} onClick={() => void loadStoryboardImageFailureHistory(imageFailureHistoryNextPage)}>加载更多生图失败记录</button>}
            </section>
            <section className="sbw-history-list" aria-label="未完成项目恢复">
              <div className="flex items-center justify-between gap-2"><strong>未完成项目</strong><button type="button" disabled={cloud.loading} onClick={() => void cloud.refresh()}>{cloud.loading ? "读取中…" : "刷新"}</button></div>
              {cloud.message && <p role="status">{cloud.message}</p>}
              {visualAssetError && <p role="alert">{visualAssetError}</p>}
              {cloud.projects.filter((project) => !project.cards?.length || project.cards.some((card) => card.videoStatus !== "done" || card.imageStatus !== "done")).map((project) => (
                <article key={`cloud-${project.id}`} data-storyboard-project-id={project.id} className="sbw-history-project">
                  <div><strong>{project.title}</strong><span>{project.submittedAt ? `最近提交 ${new Date(project.submittedAt).toLocaleString("zh-CN")}` : "尚无可靠提交时间"} · 最近保存 {new Date(project.updatedAt).toLocaleString("zh-CN")}</span></div>
                  <p>{project.cardCount} 个段落</p>
                  <div className="sbw-history-actions"><button type="button" disabled={handoffImportBlocked} onClick={async () => {
                    if (!window.confirm("打开任务会替换当前工作台内容。确认继续？")) return;
                    setVisualAssetError("");
                    const current = runRef.current;
                    const saveProject = !storyboardProjectSnapshotMatches(current, confirmedProjectSnapshot)
                      && (confirmedProjectSnapshot.startsWith(current.id + ":") || hasStoryboardProjectContent(current) || hasSubmittedWork(current));
                    await leaveAssetProject('/storyboard-workbench?projectId=' + encodeURIComponent(project.id), { saveProject });
                  }}>打开任务</button></div>
                </article>
              ))}
              {cloud.nextOffset !== null && <button type="button" disabled={cloud.loading} onClick={() => void cloud.refresh(cloud.nextOffset!)}>加载更多任务</button>}
              {history.filter((record) => !cloud.projects.some((project) => project.id === record.id) && record.cards.some((card) => card.videoStatus !== "done" || card.imageStatus !== "done" || card.imageRetryBlocked || card.imageRecoveryReady || card.videoMonitoringPaused)).map((record) => (
                <article key={record.id}>
                  <div><strong>{record.title}</strong><span>{new Date(record.updatedAt).toLocaleString("zh-CN")}</span></div>
                  <p>此浏览器待确认 · {record.cards.length} 个段落</p>
                  <div className="sbw-history-actions"><button type="button" disabled={handoffImportBlocked} onClick={() => { submittedRunIdsRef.current.add(record.id); explicitHistorySelectionRef.current = true; runRef.current = record; setRun(record); setHistoryOpen(false); setNotice(`已打开：${record.title}`); }}>打开任务</button></div>
                </article>
              ))}
            </section>
        </>}
      />}

      {previewMedia && <MediaLightbox media={previewMedia} onClose={() => setPreviewMedia(null)} />}
    </div>
  );
}

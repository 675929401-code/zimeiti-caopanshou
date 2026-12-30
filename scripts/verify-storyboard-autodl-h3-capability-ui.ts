import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  AUTODL_HOSTED_H3_WORKFLOWS,
  buildAutoDLHostedH3VideoRecord,
} from "../src/lib/autodl-hosted-h3-workflow-catalog";
import {
  resolveStoryboardVideoResolution,
  resolveStoryboardVideoSelection,
  storyboardVideoModelSelectionIssue,
  type StoryboardVideoSelectionModel,
} from "../src/lib/storyboard-video-model-selection";
import { getVideoTargetDurationOptions } from "../src/lib/video-model-capabilities";

function asSelectionModel(index: number): StoryboardVideoSelectionModel & {
  workspaceSurfaces: string[];
} {
  const record = buildAutoDLHostedH3VideoRecord(AUTODL_HOSTED_H3_WORKFLOWS[index], {
    createdAt: "2026-08-21T00:00:00.000Z",
  });
  const config = record.api_protocol_config;
  return {
    id: record.id,
    name: record.name,
    modelName: record.model_name,
    durationSeconds: record.duration_seconds,
    durationMode: "discrete",
    billingUnit: config.billing_unit,
    minDuration: Number(config.min_duration),
    maxDuration: Number(config.max_duration),
    nativeDurations: config.duration_options,
    durationStep: Number(config.duration_step),
    supportsImageInput: record.supports_image_input,
    requiresImage: record.requires_image,
    requiresSourceVideo: config.requires_source_video === true,
    supportsAudioInput: config.supports_audio_input === true,
    minReferenceImages: config.min_reference_images,
    maxReferenceImages: config.max_reference_images,
    minReferenceAudios: config.min_reference_audios,
    maxReferenceAudios: config.max_reference_audios,
    requiresFirstFrame: config.requires_first_frame,
    requiresLastFrame: config.requires_last_frame,
    referenceInputMode: String(config.workflow_input_mode || ""),
    resolutionOptions: config.resolution_options,
    defaultResolution: config.default_resolution,
    resolutionPrices: config.resolution_prices,
    aspectRatios: config.aspect_ratios,
    workspaceSurfaces: config.workspace_surfaces,
  } as StoryboardVideoSelectionModel & { workspaceSurfaces: string[] };
}

async function main() {
  const models = AUTODL_HOSTED_H3_WORKFLOWS.map((_, index) => asSelectionModel(index));
  const issues = Object.fromEntries(models.map((model) => [
    model.modelName,
    storyboardVideoModelSelectionIssue(model, { ratio: "16:9", duration: 10 }),
  ]));

  assert.equal(issues.minimax_h3_lightx2v_v5, "");
  assert.equal(issues.minimax_h3_lightx2v_no_pic, "", "text-only can run with a prompt on an empty board");
  assert.equal(issues.minimax_h3_image_audio_to_video_v2, "", "audio is optional on the current v2 workflow");
  const current = models.find(model => model.modelName === "minimax_h3_lightx2v_v5")!;
  const issue = (overrides: Partial<StoryboardVideoSelectionModel>) =>
    storyboardVideoModelSelectionIssue({ ...current, ...overrides }, { ratio: "16:9", duration: 10 });
  assert.match(issue({ requiresFirstFrame: true, requiresLastFrame: true }), /尾帧/u);
  assert.match(issue({ supportsAudioInput: true, minReferenceAudios: 1, maxReferenceAudios: 1 }), /音频/u);

  const storyboardModels = models.filter((model) => (
    model.workspaceSurfaces.includes("storyboard")
    && !storyboardVideoModelSelectionIssue(model, { ratio: "16:9", duration: 10 })
  ));
  assert.deepEqual(storyboardModels.map((model) => model.modelName), [
    "minimax_h3_lightx2v_v5",
    "minimax_h3_image_audio_to_video_v2",
  ]);

  const multiImage = models.find((model) => model.modelName === "minimax_h3_lightx2v_v5")!;
  assert.equal(resolveStoryboardVideoResolution(multiImage), "768p", "1080p costs more, keep declared 768p default");
  assert.equal(resolveStoryboardVideoResolution(multiImage, "480p"), "480p", "preserve valid explicit tier");
  assert.equal(resolveStoryboardVideoResolution(multiImage, "2K"), "768p", "correct unsupported tier");
  assert.deepEqual(getVideoTargetDurationOptions(multiImage), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(resolveStoryboardVideoSelection(multiImage, {
    ratio: "16:9",
    duration: 15,
    resolution: "2K",
  }), {
    ratio: "16:9",
    duration: 10,
    resolution: "768p",
  });

  const multiImage15 = { ...multiImage, maxDuration: 15, nativeDurations: Array.from({ length: 15 }, (_, i) => i + 1),
    defaultResolution: "480p", resolutionOptions: ["480p", "768p"], resolutionPrices: { "480p": 0.03, "768p": 0.03 } };
  assert.equal(resolveStoryboardVideoResolution(multiImage15), "768p", "equal 480p/768p price defaults to highest");
  assert.deepEqual(getVideoTargetDurationOptions(multiImage15), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

  const workbench = await readFile(path.join(process.cwd(), "src/components/storyboard-workbench.tsx"), "utf8");
  assert.match(workbench, /surface=storyboard-workbench/u);
  assert.match(workbench, /activeVideoModel\.resolutionOptions\.map/u, "resolution dropdown must use selected model options only");
  assert.match(workbench, /choices=\{activeVideoDurationOptions\}/u);
  const picker = await readFile(path.join(process.cwd(), "src/components/storyboard-duration-picker.tsx"), "utf8");
  assert.match(picker, /choices\.map/u, "use selected model options only");
  assert.match(picker, /!choices\.includes\(value\)/u);
  assert.match(workbench, /supportedImageRatios\(activeImageModel\)/u);
  assert.match(workbench, /supportedVideoRatios\(activeVideoModel\)/u);
  assert.match(workbench, /resolveStoryboardVideoSelection\(model/u);
  assert.match(workbench, /resolveStoryboardVideoResolution\(model, requested\)/u);

  console.log(JSON.stringify({
    status: "passed",
    workflowCount: models.length,
    storyboardEligible: storyboardModels.map((model) => model.modelName),
    multiImageDefaultResolution: resolveStoryboardVideoResolution(multiImage),
    equalPriceFixtureResolution: resolveStoryboardVideoResolution(multiImage15),
    paidCalls: 0,
    networkCalls: 0,
  }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import { commerceVideoParameters } from "../src/commerce/server/video-media-parameters";
import { submitVideoTask, pollVideoTask, type VideoGenerateParams, type VideoModelConfig } from "../src/lib/video-adapter";
import { isSecureSkillH3Reference, SECURE_SKILL_H3_REFERENCE_CONTRACT } from "../src/lib/video-secure-skill-h3-reference";

const settings = {
  adapter_contract: SECURE_SKILL_H3_REFERENCE_CONTRACT, provider_group_id: 36,
  aspect_ratios: ["9:16","16:9"], resolution_options: ["720p"], required_reference_images: 0,
  max_reference_images: 9, max_reference_audios: 3, max_reference_videos: 1, supports_audio_input: true,
  supports_source_video: true, supports_source_video_input: true, workflow_input_mode: "multi_image_audio" as const,
};
const config: VideoModelConfig = {
  id: "h3-fixture", name: "H3", provider: "secure_skill_video", model_name: "minimax-h3",
  protocol_type: "secure_skill_video", api_endpoint: "https://token.secure-skill.com/v1", api_key: "offline-only",
  price_per_use: .1, supports_image_input: true, duration_seconds: 5, api_protocol_config: settings,
};
const base: VideoGenerateParams = {
  prompt: "商品主体保持一致，镜头缓慢推进", duration: 4, resolutionTier: "720p", aspectRatio: "9:16",
  generateAudio: true, idempotencyKey: "h3-offline-fixture",
};
const url = "https://token.secure-skill.com/v1/videos", task = "h3-fixture-1";
const image = "https://media.invalid/shirt.png", image2 = "https://media.invalid/hat.png";
const video = "https://media.invalid/source.mp4?signature=private-fixture", audio = "https://media.invalid/music.wav";
const output = "https://media.invalid/done.mp4";
const invalidMedia = new URL(image);
invalidMedia.username = "fixture";
const media = {images: [image, image2], videos: [video], audios: [audio]};
const requests: { url: string; init?: RequestInit; body?: Record<string, unknown> }[] = [];
let reply: unknown = { task_id: task, request_id: "trace", status: "pending" }, http = 200;
const original = globalThis.fetch;
async function main() {
  globalThis.fetch = async (input, init) => {
    requests.push({url: String(input), init, body: init?.body ? JSON.parse(String(init.body)) : undefined});
    if (reply === "lost") throw Error("simulated timeout");
    if (reply === "malformed") return new Response("not json");
    return Response.json(reply, {status: http});
  };
  assert(isSecureSkillH3Reference(config));
  assert(isSecureSkillH3Reference({...config, api_protocol_config: {...settings, provider_group_id: "36"}}));
  assert(!isSecureSkillH3Reference({...config, api_protocol_config: {provider_group_id: 36}}));
  for (const change of [
    {model_name: "minimax-h3-alt"}, {protocol_type: "toapis_video"}, {api_endpoint: "https://token.secure-skill.com.invalid"},
    {api_endpoint: "http://token.secure-skill.com"}, {api_endpoint: "https://token.secure-skill.com:8443"},
    {api_endpoint: "https://token.secure-skill.com/?q=1"}, {api_endpoint: "https://user@token.secure-skill.com"},
    {api_protocol_config: {...settings, provider_group_id: 37}}, {api_protocol_config: {...settings, provider_group_id: "036"}},
  ]) {
    const bad = {...config, ...change};
    assert(!isSecureSkillH3Reference(bad));
    await assert.rejects(() => submitVideoTask(bad, base));
    await assert.rejects(() => pollVideoTask(bad, task));
  }
  await assert.rejects(() => pollVideoTask(config, "../other"));
  for (const invalid of [
    {duration: 3}, {duration: 16}, {duration: 4.5}, {aspectRatio: "1:1"}, {generateAudio: false},
    {resolutionTier: "2K"}, {resolution: "1080p"}, {negativePrompt: "不要字幕"}, {prompt: " "}, {prompt: "字".repeat(2001)},
    {imageUrl: image, lastFrameUrl: image2, sourceVideoUrl: video}, {lastFrameUrl: image2},
    {sourceVideoUrl: "http://media.invalid/ref"}, {sourceVideoUrl: "https://127.0.0.1/secret"},
    {imageUrls: [image, ""]}, {imageUrls: [image, image]}, {imageUrls: [image, invalidMedia.href]},
    {audioUrls: [audio, "data:audio/wav;base64,no"]}, {imageUrls: Array.from({length:10}, (_,i) => image+i)},
    {audioUrls: Array.from({length:4}, (_,i) => audio+i)},
  ]) await assert.rejects(() => submitVideoTask(config, {...base, ...invalid}));
  assert.throws(() => commerceVideoParameters(config, base, media, true));
  assert.throws(() => commerceVideoParameters(config, base, {...media, videos: [video, video+"2"]}, false));
  assert.equal(requests.length, 0);
  const params = commerceVideoParameters(config, base, media, false);
  const ack = await submitVideoTask(config, params);
  assert.equal(ack.taskId, task);
  assert.equal(ack.status, "queued");
  const post = requests.at(-1)!;
  assert.equal(post.url, url);
  assert.equal(post.init?.method, "POST");
  assert.equal(post.init?.redirect, "error");
  assert(post.init?.signal instanceof AbortSignal);
  assert.equal(new Headers(post.init.headers).get("Authorization"), "Bearer offline-only");
  assert.equal(new Headers(post.init.headers).get("X-Idempotency-Key"), base.idempotencyKey);
  assert.deepEqual(post.body, {
    model: "minimax-h3", prompt: base.prompt, duration: 4, ratio: "9:16", resolution: "720p",
    image_urls: media.images, video_urls: media.videos, audio_urls: media.audios,
  });
  reply = {id: task, status: "processing"};
  const aliases = await submitVideoTask(config, {...base, imageUrls: media.images, imageUrl: image,
    referenceImageUrl: image2, sourceVideoUrl: video, audioUrl: audio, audioUrls: [audio]});
  assert.equal(aliases.taskId, task);
  assert.deepEqual(requests.at(-1)?.body, post.body);
  await submitVideoTask(config, {...base, duration: 15, aspectRatio: "16:9"});
  assert.deepEqual(requests.at(-1)?.body, {model: "minimax-h3", prompt: base.prompt, duration: 15, ratio: "16:9", resolution: "720p"});
  await submitVideoTask(config, {...base, imageUrl: image});
  assert.deepEqual(requests.at(-1)?.body?.image_urls, [image]);
  const twelve = {...base, imageUrls: Array.from({length:9}, (_,i) => image+i),
    audioUrls: Array.from({length:3}, (_,i) => audio+i)};
  const beforeLimit = requests.length;
  await assert.rejects(() => submitVideoTask(config, {...twelve, sourceVideoUrl: video}), /参考素材总数最多 12 个/);
  assert.equal(requests.length, beforeLimit, "13 references must be rejected before dispatch");
  await submitVideoTask(config, twelve);
  assert.equal((requests.at(-1)?.body?.image_urls as string[]).length, 9);
  assert.equal((requests.at(-1)?.body?.audio_urls as string[]).length, 3);
  for (const lost of ["lost", "malformed", {request_id: "trace"}, {task_id: "../other"}]) {
    const before: number = requests.length;
    reply = lost;
    assert.equal((await submitVideoTask(config, params)).submissionOutcome, "unknown");
    assert.equal(requests.length, before + 1);
  }
  for (http of [408,502]) {
    reply = {request_id: "trace", error: "provider timeout"};
    const beforeTimeout: number = requests.length;
    assert.equal((await submitVideoTask(config, params)).submissionOutcome, "unknown");
    assert.equal(requests.length, beforeTimeout + 1);
  }
  http = 429;
  reply = {request_id: "trace", error: "rate limit exceeded"};
  const beforeRate = requests.length;
  const limited = await submitVideoTask(config, params);
  assert.equal(limited.status, "failed");
  assert.equal(limited.taskId, "");
  assert.equal(limited.submissionRejection, "RATE");
  assert.equal(requests.length, beforeRate + 1);
  http = 422;
  reply = { request_id: "trace", error: { code: "invalid_request_error", message: "invalid video " + video } };
  const refused = await submitVideoTask(config, params);
  assert.equal(refused.status, "failed");
  assert.match(refused.error!, /invalid video/u);
  assert.doesNotMatch(JSON.stringify(refused), /media\.invalid|private-fixture/u);
  const firstPoll = requests.length;
  for (http of [408,429,503]) assert.equal((await pollVideoTask(config, task)).status, "processing");
  http = 200;
  for (const body of [null, {id: "wrong", status: "success", url: output}, {status: "completed"}, {status:"running", url: video}]) {
    reply = body;
    const pending = await pollVideoTask(config, task);
    assert.equal(pending.status, "processing");
    assert(!pending.videoUrl);
  }
  reply = {task_id: task, status: "failed", error: {message: "wrong input " + video}};
  const failed = await pollVideoTask(config, task);
  assert.match(failed.error!, /wrong input/u);
  assert.doesNotMatch(JSON.stringify(failed), /media\.invalid|private-fixture/u);
  reply = {id: task, status: "completed", video_url: output, progress: 100};
  const delivered = await pollVideoTask(config, task);
  assert.equal(delivered.status, "success");
  assert.equal(delivered.videoUrl, output);
  for (const request of requests.slice(firstPoll)) {
    assert.equal(request.init?.method, "GET");
    assert.equal(request.init?.redirect, "error");
    assert.equal(request.url, url + "/" + task);
  }
  const legacy = {...config, api_protocol_config: {...settings, adapter_contract: undefined}};
  const beforeLegacy = requests.length;
  assert.equal((await submitVideoTask(legacy, params)).status, "failed");
  assert.equal(requests.length, beforeLegacy);
  await submitVideoTask(legacy, {...base, resolutionTier: "2K", imageUrl: image});
  assert.equal(requests.at(-1)?.body?.resolution, "2k");
  console.log(JSON.stringify({pass:true, intercepted:requests.length, networkCalls:0, paidCalls:0}));
}
main().catch(error => {console.error(error); process.exitCode = 1;}).finally(() => {globalThis.fetch = original;});

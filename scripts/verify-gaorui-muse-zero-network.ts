import assert from "node:assert/strict";
import { submitVideoTask, type VideoModelConfig, type VideoGenerateParams } from "../src/lib/video-adapter";
import { buildSecureSkillImagePayload, GAORUI_MUSE_IMAGE_CONTRACT } from "../src/lib/secure-skill-image-adapter";
import { commerceImageGenerationRequest } from "../src/lib/commerce-image-protocol";

async function verifyMuse() {
  const savedFetch = globalThis.fetch;
  const payloads: Record<string, unknown>[] = [];
  const cfg = { protocol_type: "gaorui_video", model_name: "muse-video-2.0", api_endpoint: "https://gaorui.cc/v1",
    api_key: "fixture", supports_image_input: true, duration_seconds: 4,
    api_protocol_config: { adapter_contract: "gaorui_muse_video_2.v1" } } as VideoModelConfig;
  const img = "https://assets.example.com/original.jpg", clip = "https://assets.example.com/ref.mp4";
  const run = (params: Partial<VideoGenerateParams>) => submitVideoTask(cfg, {prompt: "场景", ...params});
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://gaorui.cc/v1/videos");
    assert.equal(init?.method, "POST");
    payloads.push(JSON.parse(String(init?.body)));
    return Response.json({ id: "fixture-task", status: "queued" });
  };
  try {
    assert.equal((await run({})).taskId, "fixture-task");
    assert.deepEqual(payloads[0], { model: cfg.model_name, prompt: "场景", seconds: "4", resolution: "720p", aspect_ratio: "16:9", mute_voice: false });
    await run({ referenceImageUrl: img, sourceVideoUrl: clip, duration: 30 });
    assert.deepEqual(payloads[1].reference_images, [img]);
    assert.deepEqual(payloads[1].reference_videos, [clip]);
    assert.equal(payloads[1].first_frame, undefined);
    await run({imageUrl:img,lastFrameUrl:img, aspectRatio:"9:16"});
    assert.equal(payloads[2].last_frame,img);
    await run({sourceVideoUrl:clip,seedanceVideoMode:"extend"});
    assert.equal(payloads[3].previous_video,clip);
    for (const params of [{duration:3},{duration:31},{duration:4.5},{resolutionTier:"1080p"},{imageUrl:"http://127.0.0.1/ref"},
      {aspectRatio:"2:1"},{lastFrameUrl:img},{imageUrls:Array(21).fill(img)},{audioUrls:Array(6).fill(clip)},
      {imageUrl:img,referenceImageUrl:img},{generateAudio:false}]) await assert.rejects(run(params));
    await assert.rejects(submitVideoTask({...cfg,api_endpoint:"https://example.com/v1"},{prompt:"场景"}));
    assert.equal(payloads.length,4);
    const input = {modelName:"muse-image-2.0-sync", prompt:"城市", resolution:"2K" as const, aspectRatio:"3:4", providerContract:GAORUI_MUSE_IMAGE_CONTRACT};
    assert.deepEqual(buildSecureSkillImagePayload(input), {model:input.modelName, prompt:"城市", n:1, size:"2K", aspectRatio:"3:4", response_format:"url"});
    assert.throws(()=>buildSecureSkillImagePayload({...input,resolution:"1K"}));
    const edit=commerceImageGenerationRequest({...input, endpoint:cfg.api_endpoint,provider:"openai_compat",pixelSize:"",referenceImageUrls:[img],
      maxReferenceImages:9,config:{provider_contract:input.providerContract},contract:{requestProtocol:"images_generations",referenceTransport:"generations_url_array",source:"configured"}});
    assert.equal(edit.url,"https://gaorui.cc/v1/images/edits");
    assert.deepEqual((edit.body as Record<string,unknown>).input_images,[img]);
  } finally { globalThis.fetch = savedFetch; }
  console.log("PASS Meta Muse 2.0 video, 2K image, cost boundaries and rejection before network");
}
verifyMuse().catch(error=>{console.error(error);process.exitCode=1;});

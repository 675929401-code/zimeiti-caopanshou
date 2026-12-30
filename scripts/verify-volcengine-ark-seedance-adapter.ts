import assert from "node:assert/strict";
import { autoDetectProtocol, pollVideoTask, submitVideoTask, validateVideoParameterContract, type VideoModelConfig } from "../src/lib/video-adapter";
import { directArkAdaptiveFirstFrame, doubaoSeedanceTaskBody as body, doubaoSeedanceResolutions as resolutions } from "../src/lib/video-doubao-seedance-relay";
import { resolveAiVideoInputAspectRatio } from "../src/lib/ai-video-page-capabilities";

const root = "https://ark.cn-beijing.volces.com";
const channel = "volcengine-ark-direct";
const protocol = "secure_skill_doubao_seedance";
const mini = "doubao-seedance-2-0-mini-260615";
const fast = "doubao-seedance-2-0-fast-260128";
const flash = "doubao-seedance-2-5-flash-261115";
const flagship = "doubao-seedance-2-6-261215";
const model = (id: string): VideoModelConfig => ({
  id, name: id, model_name: id, provider: protocol, protocol_type: protocol, api_key: "fixture-key",
  api_endpoint: root, duration_seconds: 10, supports_image_input: true, price_per_use: 0,
  api_protocol_config: { provider_channel: channel, default_resolution: "720p", resolution_options: ["720p"] },
});
const base = { prompt: "介绍背包提手", duration: 10, aspectRatio: "9:16", resolutionTier: "720p" };
const urls = (n: number, ext = "png") => Array.from({length:n}, (_, i) => "https://example.com/" + i + "." + ext);
const imageUrl = urls(1)[0], lastFrameUrl = urls(2)[1], audioUrl = urls(1,"wav")[0], sourceVideoUrl = urls(1,"mp4")[0];
const roles = (result: Record<string,unknown>) => (result.content as Array<{role?:string;type:string}>).map(i => i.role || i.type);

async function main() {
  for (const id of [flash, flagship, "doubao-seedance-2-5-260628"]) {
    const c = model(id);
    assert.equal(directArkAdaptiveFirstFrame(c), true);
    const caps = { firstFrameRatioPolicy: directArkAdaptiveFirstFrame(c) ? "adaptive" : undefined };
    const aspectRatio = resolveAiVideoInputAspectRatio(caps, "16:9", { imageUrl });
    assert.equal(aspectRatio, "adaptive");
    assert.equal(validateVideoParameterContract(c, { ...base, imageUrl, aspectRatio })?.code, undefined);
    assert.equal(resolveAiVideoInputAspectRatio(caps, "9:16", {}), "9:16");
    assert.equal(validateVideoParameterContract(c, { ...base, imageUrls: [imageUrl] })?.code, undefined);
    assert.equal(directArkAdaptiveFirstFrame({ ...c, api_endpoint: root + ".invalid" }), false);
    assert.equal(directArkAdaptiveFirstFrame({ ...c, api_endpoint: "https://token.secure-skill.com", api_protocol_config: { provider_channel: "secure-skill:48" } }), false);
  }
  assert.equal(directArkAdaptiveFirstFrame(model(mini)), false);
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    assert.equal(init?.redirect, "error");
    const post = init?.method === "POST";
    const endpoint = root + "/api/v3/contents/generations/tasks" + (post ? "" : "/cgt-fixture");
    assert.equal(String(input), endpoint);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-key");
    calls.push(String(input));
    if (post) {
      const wire = JSON.parse(String(init?.body));
      assert.equal(wire.generate_audio, false);
      assert.equal(wire.resolution, "720p");
      assert.equal(wire.duration, 10);
      assert.deepEqual(roles(wire), ["text","reference_image","reference_video","reference_audio"]);
    }
    return Response.json(post ? {id:"cgt-fixture",status:"queued"} : {
      id:"cgt-fixture", status:"succeeded", content:{video_url:"https://example.com/result.mp4"},
      usage:{completion_tokens:432000,total_tokens:432000},
    });
  };
  try {
    for (const [id,maxSec,maxImages,maxAudio] of [[mini,15,9,3],[fast,15,9,3],[flash,30,10,5],[flagship,30,30,10]] as const) {
      const c = model(id);
      assert.equal(autoDetectProtocol(root,id),protocol);
      assert.equal(body(c,{...base,duration:maxSec}).duration,maxSec);
      assert.equal(body(c,{...base,duration:4}).duration,4);
      for (const duration of [0,3,4.5,maxSec+1]) assert.equal(validateVideoParameterContract(c,{...base,duration})?.parameter,"duration");
      assert.equal(body(c,{...base}).generate_audio,true);
      assert.equal(body({...c,api_protocol_config:{...c.api_protocol_config,generate_audio:false}},base).generate_audio,false);
      assert.equal(body(c,{...base,generateAudio:false}).generate_audio,false);
      assert.equal(body(c,{...base,generateAudio:true}).generate_audio,true);
      const full = body(c,{...base,imageUrls:urls(maxImages),audioUrls:urls(maxAudio,"wav"),sourceVideoUrl});
      assert.equal(roles(full).length,2+maxImages+maxAudio);
      assert.throws(()=>body(c,{...base,imageUrls:urls(maxImages+1)}),/最多/);
      assert.throws(()=>body(c,{...base,imageUrls:[imageUrl],audioUrls:urls(maxAudio+1,"wav")}),/最多/);
      assert.throws(()=>body(c,{...base,imageUrl,lastFrameUrl,audioUrl,aspectRatio:"adaptive"}),/混用/);
      assert.throws(()=>body(c,{...base,imageUrl,sourceVideoUrl,aspectRatio:"adaptive"}),/混用/);
      assert.deepEqual(roles(body(c,{...base,imageUrl,aspectRatio:"adaptive"})),["text","first_frame"]);
      assert.deepEqual(roles(body(c,{...base,imageUrl,lastFrameUrl,aspectRatio:"adaptive"})),["text","first_frame","last_frame"]);
      assert.deepEqual(roles(body(c,{...base,referenceImageUrl:imageUrl})),["text","reference_image"]);
      if(maxSec===15) {
        assert.throws(()=>body(c,{...base,audioUrl}),/参考音频/);
      } else {
        assert.deepEqual(roles(body(c,{...base,prompt:"",audioUrl})),["reference_audio"]);
        assert.throws(()=>body(c,{...base,imageUrl}),/自适应/);
        assert.throws(()=>body(c,{...base,sourceVideoUrl,seedanceVideoMode:"edit"}),/时长/);
        assert.throws(()=>body(c,{...base,sourceVideoUrl,seedanceVideoMode:"extend"}),/自适应/);
        assert.equal(body(c,{...base,sourceVideoUrl,seedanceVideoMode:"edit",duration:-1,aspectRatio:"adaptive"}).duration,-1);
      }
      const sent=await submitVideoTask(c,{...base,imageUrls:[imageUrl],sourceVideoUrl,audioUrl,generateAudio:false});
      assert.equal(sent.status,"queued");
      const done=await pollVideoTask(c,sent.taskId);
      assert.equal(done.status,"success");assert.equal(done.usage?.completionTokens,432000);
      assert.equal(done.videoUrl,"https://example.com/result.mp4");
    }
    const pending = {...base, referenceImageUrl:"generated-image://" + "a".repeat(64) + "?crop=0,0,400,600"};
    assert.equal(validateVideoParameterContract(model(flash),pending),null);
    await assert.rejects(()=>submitVideoTask(model(flash),pending),/HTTP/);
    const all={provider_channel:channel,resolution_options:["480p","720p","1080p","4K"]};
    assert.deepEqual(resolutions(flagship,all),["720p","1080p","4k"]);
    for(const id of [flash,fast,mini])assert.deepEqual(resolutions(id,all),["480p","720p"]);
    for(const id of [mini,flagship]) {
      assert.notEqual(autoDetectProtocol("https://token.secure-skill.com",id),protocol);
      assert.throws(()=>body({...model(id),api_protocol_config:{provider_channel:"secure-skill:48"}},base),/域名/);
    }
    for(const api_endpoint of [root+"/api/plan/v3",root+".example.com",root+"?bad=1",root+":8443",root.replace("https:","http:"),root.replace("https://","https://x@"),"https://token.secure-skill.com"]) {
      const c = {...model(fast),api_endpoint};
      await assert.rejects(()=>submitVideoTask(c,base),/域名/);
      await assert.rejects(()=>pollVideoTask(c,"cgt-fixture"),/域名/);
    }
    assert.equal(calls.length,8);
    console.log("PASS Ark 4 SKUs, 8 simulated requests, ownership of endpoint, media roles, duration, audio, usage. No network, database or orders.");
  } finally { globalThis.fetch = original; }
}
void main();

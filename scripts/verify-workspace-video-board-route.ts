import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type VideoModelConfig, submitVideoTask } from "../src/lib/video-adapter";
import { workspaceVideoRoute } from "../src/lib/server/workspace-video-route";
import { openWorkspaceVideo, prepareWorkspaceInputs, sealWorkspaceVideo } from "../src/lib/server/workspace-video-envelope";
import { buildVideoRoutingSnapshot } from "../src/lib/video-routing-snapshot";
import { TOAPIS_MAINLAND_VIDEO_ENDPOINT, TOAPIS_VIDEO_ENDPOINT } from "../src/lib/toapis-video-contract";

async function verify() {
  const oldSecret = process.env.JWT_SECRET;
  const oldFetch = globalThis.fetch;
  process.env.JWT_SECRET = randomUUID();
  const identity = { taskIdInternal: "fixture", userId: "test", requestFingerprint: "fixture" };
  const settings = {
    id: "fixture", name: "Grok", model_name: "grok-imagine-video-1.5", api_key: "fixture", provider: "test",
    api_endpoint: "https://token.secure-skill.com", protocol_type: "secure_skill_grok_video", price_per_use: 1,
    duration_seconds: 10, max_duration: 15, supports_image_input: true,
    api_protocol_config: { provider_group_id: 72, provider_channel: "secure-skill:72", billing_unit: "output_second",
      capability_contract_verified: true, submit_path: "/openai/v1/videos", poll_path: "/v1/videos/{id}",
      default_resolution: "720p", resolution_options: ["720p","1080p"], max_duration: 15, duration_step: 1,
      min_duration: 8, min_submit_duration: 8, duration_options: [8,9,10,11,12,13,14,15] },
  };
  const current = workspaceVideoRoute(settings);
  assert.equal(current.api_protocol_config.min_duration, 1);
  const domestic = { ...settings, protocol_type: "toapis_video", api_endpoint: TOAPIS_VIDEO_ENDPOINT };
  assert.equal(workspaceVideoRoute(domestic).api_endpoint, TOAPIS_MAINLAND_VIDEO_ENDPOINT);
  for (const row of [settings, domestic]) {
    for (const candidate of [row, workspaceVideoRoute(row)]) {
      const { configVersion: version, apiEndpoint: endpoint } = buildVideoRoutingSnapshot(candidate);
      const restored = workspaceVideoRoute(row, { endpoint, version });
      assert.equal(buildVideoRoutingSnapshot(restored).configVersion, version);
      const changed = workspaceVideoRoute({ ...row, model_name: "another" }, { endpoint, version });
      assert.notEqual(buildVideoRoutingSnapshot(changed).configVersion, version);
    }
  }
  const sources = [1,2,3,4].map(i => "https://example.org/panel" + i + ".jpg");
  const prompt = "第1格冲过去，第2格仔细嗅，第3格抬耳，第4格趴下";
  const params = { prompt, duration: 10, resolutionTier: "720p", imageUrl: "https://example.org/board.jpg" };
  const bodies: Array<{prompt:string; reference_images?: Array<{url:string}>; input_reference?: {image_url:string}}> = [];
  globalThis.fetch = async (_, init) => {
    assert.equal(init?.method, "POST");
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({id:"test-123", status:"queued"});
  };
  try {
    for (const [group, seconds, expected] of [[72,8,4],[72,10,4],[27,15,1],[72,15,1]] as const) {
      const config = { ...current, api_protocol_config: { ...current.api_protocol_config, provider_group_id: group } } as VideoModelConfig;
      const board = { ...params, duration: seconds, prompt: "整板底栏按格对应。" + prompt };
      for (const missing of [undefined, async () => null]) {
        await assert.rejects(prepareWorkspaceInputs(config, board, true, missing), /视频未提交/u);
        assert.equal((await prepareWorkspaceInputs(config, params, true, missing)).panels, undefined);
      }
      const payload = await prepareWorkspaceInputs(config, { ...params, duration:seconds }, true, async first => first ? sources.slice(0,1) : sources);
      const sealed = sealWorkspaceVideo(identity, payload);
      assert.ok(!sealed.includes(sources[0]));
      const restored = openWorkspaceVideo(identity, sealed);
      assert.equal(restored.params.storyboardBoardReference, true);
      const result = await submitVideoTask(config, restored.params);
      assert.equal(result.taskId, "test-123");
      const body = bodies.at(-1)!;
      assert.ok(!JSON.stringify(body).includes("board.jpg"));
      if (expected === 4) assert.deepEqual(body.reference_images?.map(img => img.url), sources);
      else assert.equal(body.input_reference?.image_url, sources[0]);
      assert.match(body.prompt, /全屏/u);
    }
    const cfg = current as VideoModelConfig;
    for (const [storyboard, text] of [[false,prompt],[true,prompt + "第5格"],[true,"普通照片"]] as const) {
      const input = await prepareWorkspaceInputs(cfg, {...params, prompt:text}, storyboard, async () => { throw Error("UNEXPECTED_SPLIT"); });
      assert.equal(input.panels, undefined);
    }
    await assert.rejects(prepareWorkspaceInputs(cfg, params, true, async () => sources.slice(0,3)), /PANEL_COUNT/);
    const five = { ...params, prompt: "时长15秒。五格分镜，下方全宽第5格。五镜四切。" + prompt + "，第5格她笑了", duration: 15 };
    for (const group of [27, 72]) {
      const config = { ...current, api_protocol_config: { ...current.api_protocol_config, provider_group_id: group } } as VideoModelConfig;
      await assert.rejects(prepareWorkspaceInputs(config, five, true, async () => null), /五格.*未提交/u);
      await assert.rejects(prepareWorkspaceInputs(config, five, true, async () => sources), /PANEL_COUNT/u);
      const payload = await prepareWorkspaceInputs(config, five, true, async (only, count) => {
        assert.equal(only, true);
        assert.equal(count, 5);
        return sources.slice(0, 1);
      });
      const restored = openWorkspaceVideo(identity, sealWorkspaceVideo(identity, payload));
      await submitVideoTask(config, restored.params);
      const body = bodies.at(-1)!;
      assert.equal(body.input_reference?.image_url, sources[0]);
      assert.equal(body.reference_images, undefined);
      assert.match(body.prompt, /第5镜她笑了/u);
      assert.doesNotMatch(body.prompt, /全宽|第5格|五格分镜/u);
    }
    const alt = { ...params, duration: 8, prompt: "四镜三切。Frame 1，Frame 2，Frame 3，Frame 4。" };
    const alternate = await prepareWorkspaceInputs(cfg, alt, true, async () => sources);
    assert.equal(alternate.panels?.length, 4);
    assert.equal((await prepareWorkspaceInputs(cfg, { ...alt, prompt: "Frame 1 Frame 2 Frame 3 Frame 4" }, true, async () => sources)).panels, undefined);
    assert.equal(bodies.length, 6);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
  console.log("PASS queue routing, panel ordering and single-frame dispatch. No external calls.");
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });

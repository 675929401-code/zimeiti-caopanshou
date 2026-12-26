// No provider traffic. Use the real parser and proxy with a simulated idle clock.
import assert from "node:assert/strict";
import { composeLlmRequestMessages, resolveLinkedModelRuntime } from "../src/lib/server/llm-standard-request-preparation";
import { getLLMProxy } from "../src/lib/llm-proxy/proxy";
import { chatConnectionOptions } from "../src/lib/llm-proxy/chat-connection";
import type { Dispatcher } from "undici";
import {
  isLongHighEnergyScript, shouldExtendHighEnergyStreamWait, STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID, STORY_DIRECTOR_MOVIE_AGENT_ID,
} from "../src/lib/story-director-overtime-gate";

const card = { id: STORY_DIRECTOR_HIGH_ENERGY_AGENT_ID };
function input(length: number) {
  const lines = Array.from({ length: Math.ceil(length / 60) }, (_, i) =>
    (i + 1) + ".【" + "字".repeat(Math.min(60, length - i * 60)) + "】");
  return { role: "user", content: ["segmented_script：", ...lines, "target_duration_seconds：10秒版：每段4个镜头"].join("\n") };
}
const long = input(600);
assert.equal(isLongHighEnergyScript(card, [input(360)]), true);
assert.equal(isLongHighEnergyScript(card, [input(359)]), false);
assert.equal(isLongHighEnergyScript(card, [long, input(45)]), false);
assert.equal(isLongHighEnergyScript(card, [{ role: "assistant", content: long.content }]), false);
assert.equal(isLongHighEnergyScript(card, [{ role: "user", content: "字".repeat(700) }]), false);
assert.equal(isLongHighEnergyScript(card, [{ ...long, content: long.content.replace("2.【", "1.【") }]), false);
assert.equal(isLongHighEnergyScript(card, [{ role: "user", content: input(60).content + "\nspecial_notes：\n" + long.content }]), false);
assert.equal(isLongHighEnergyScript(null, [long]), false);
assert.equal(isLongHighEnergyScript({ id: STORY_DIRECTOR_MOVIE_AGENT_ID }, [long]), false);
assert.equal(isLongHighEnergyScript({ id: "other" }, [long]), false);

const ordinary = (length: number) => ({ role: "user", content: input(length).content + "\nvisual_asset_mode：普通模式" });
const single = ordinary(47);
const multiple = ordinary(108);
assert.equal(shouldExtendHighEnergyStreamWait(card, [single]), true);
assert.equal(shouldExtendHighEnergyStreamWait(card, [multiple]), true);
assert.equal(shouldExtendHighEnergyStreamWait(card, [long]), true);
assert.equal(shouldExtendHighEnergyStreamWait(card, [long, { role: "user", content: "请解释一下" }]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [input(45)]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ ...multiple, content: multiple.content.replace("2.【", "1.【") }]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ ...single, content: single.content.replace("10秒版", "未知") }]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ ...single, content: single.content.replace("visual_asset_mode", "special_notes：\nvisual_asset_mode") }]), false);
const beforeNotes = [input(45).content, "video_model_profile：自动通用", "aspect_ratio：16:9", "animation_style：3D动画"].join("\n");
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ role: "user", content: beforeNotes + "\nspecial_notes：\n当代家庭客厅。\nvisual_asset_mode：普通模式" }]), true);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ role: "user", content: input(45).content + "\nspecial_notes：\n" + beforeNotes + "\nvisual_asset_mode：普通模式" }]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ ...single, content: single.content.replace("segmented_script", "提问") }]), false);
assert.equal(shouldExtendHighEnergyStreamWait({ id: STORY_DIRECTOR_MOVIE_AGENT_ID }, [single]), false);
assert.equal(shouldExtendHighEnergyStreamWait({ id: "other" }, [multiple]), false);
assert.equal(shouldExtendHighEnergyStreamWait(card, [{ ...single, role: "assistant" }]), false);

const originalFetch = globalThis.fetch;
const originalTimer = globalThis.setTimeout;
const frame = (delta: object) => new TextEncoder().encode("data: " + JSON.stringify({ choices: [{ delta, finish_reason: null }] }) + "\n\n");
async function exercise(extended: boolean, phase: "begin" | "reasoning" | "text" | "next" | "finish" | "complete") {
  const deadlines: number[] = [];
  const socketDeadlines: (number | null | undefined)[] = [];
  const headerDeadlines: (number | null | undefined)[] = [];
  const pool = chatConnectionOptions.dispatcher;
  const saved = Object.getOwnPropertyDescriptor(pool, "dispatch");
  Object.defineProperty(pool, "dispatch", {
    configurable: true,
    value(options: Dispatcher.DispatchOptions) {
      socketDeadlines.push(options.bodyTimeout);
      headerDeadlines.push(options.headersTimeout);
      return true;
    },
  });
  let posts = 0;
  let cancel = 0;
  let request = "";
  const proxy = getLLMProxy({ apiBase: "https://example.invalid/v1", apiKey: "fixture", timeout: 120,
    retryCount: 0, longDirectorOpening: extended });
  globalThis.fetch = async (_url, init) => {
    assert.equal(init?.method, "POST");
    const { dispatcher } = init as RequestInit & { dispatcher: Dispatcher };
    assert.equal(dispatcher === pool, !extended);
    dispatcher.dispatch({ origin: "http://localhost", method: "POST", path: "/" }, {});
    request = String(init?.body);
    assert.doesNotMatch(request, /longDirectorOpening/);
    posts++;
    return new Response(new ReadableStream<Uint8Array>({
      start(c) {
        if (phase === "reasoning") c.enqueue(frame({reasoning_content: "planning"}));
        if (phase !== "begin" && phase !== "reasoning") c.enqueue(frame({content: "frame"}));
        if (phase === "next") c.enqueue(frame({content: "next frame"}));
        if (phase === "finish") c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'));
        if (phase === "complete") c.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
      },
      cancel() { cancel++; },
    }), { headers: { "Content-Type": "text/event-stream" } });
  };
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    deadlines.push(ms);
    return originalTimer(fn, 5);
  }) as typeof setTimeout;
  try {
    const stream = await proxy.chatStream({ model: "fixture", messages: [long] });
    const result = await new Response(stream).text();
    const initial = extended ? 900000 : 60000;
    const content = extended ? 300000 : 60000;
    const expected = [extended ? 900000 : 120000, initial];
    if (phase !== "begin") expected.push(phase === "reasoning" ? initial : content);
    if (phase === "next") expected.push(content);
    if (phase === "finish") expected.push(60000);
    assert.equal(deadlines.length, expected.length);
    deadlines.forEach((actual, i) => assert.ok(actual <= expected[i] && actual >= expected[i] - (extended ? 1000 : 0),
      "unexpected deadline at " + phase + " read " + i + ": " + actual));
    assert.equal(posts, 1);
    assert.deepEqual(socketDeadlines, [extended ? 905000 : undefined]);
    assert.deepEqual(headerDeadlines, [extended ? 905000 : undefined]);
    assert.equal(cancel, 1);
    if (phase === "complete") {
      assert.match(result, /\[DONE\]/);
      assert.doesNotMatch(result, /LLM_UPSTREAM_RESULT_UNKNOWN/);
    } else {
      assert.match(result, /LLM_UPSTREAM_RESULT_UNKNOWN/);
      assert.doesNotMatch(result, /\[DONE\]/);
    }
    return request;
  } finally {
    if (saved) Object.defineProperty(pool, "dispatch", saved);
    else Reflect.deleteProperty(pool, "dispatch");
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimer;
  }
}

// Race the real stream reader with a provider that stays active for over an
// hour, then a relay that keeps pinging after useful output has stopped.
async function verifyActivity(pingsOnly: boolean) {
  const originalNow = Date.now;
  let clock = 1_000_000, calls = 0, pulls = 0;
  const encoder = new TextEncoder();
  Date.now = () => clock;
  globalThis.fetch = async () => {
    calls++;
    return new Response(new ReadableStream<Uint8Array>({
      async pull(c) {
        await new Promise<void>(resolve => originalTimer(resolve, 1));
        clock += 240_000;
        pulls++;
        if (pulls > 20) c.enqueue(encoder.encode("data: [DONE]\n\n"));
        else if (pingsOnly && pulls > 1) c.enqueue(encoder.encode(": keepalive\n\n"));
        else c.enqueue(frame({content: "frame" + pulls}));
      },
    }), {headers: {"Content-Type": "text/event-stream"}});
  };
  try {
    const proxy = getLLMProxy({apiBase: "https://example.invalid/v1", apiKey: "fixture", timeout: 120,
      retryCount: 0, longDirectorOpening: true});
    const result = await new Response(await proxy.chatStream({model: "fixture", messages: [single]})).text();
    assert.equal(calls, 1);
    assert.equal(result.includes("[DONE]"), !pingsOnly);
    assert.equal(result.includes("LLM_UPSTREAM_RESULT_UNKNOWN"), pingsOnly);
    assert.equal(result.includes("frame20"), !pingsOnly);
  } finally {
    Date.now = originalNow;
    globalThis.fetch = originalFetch;
  }
}
async function verifyContext() {
  const messages = Array.from({ length: 61 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user", content: "turn" + i + " / " + "字".repeat(2000),
  }));
  const body = { messages, stream: true, maxContextTokens: 0, maxContextRounds: 0 };
  async function compose(id: string, savedId: string, rounds = 0, tokens = 0) {
    const agentRow = { id: savedId, name: "fixture", source: "llm", system_prompt: "fixture",
      max_context_rounds: rounds, max_context_tokens: tokens };
    const runtime = resolveLinkedModelRuntime(body, agentRow, {max_context_rounds: 8, max_context_tokens: 16000});
    return composeLlmRequestMessages({ ...runtime, agentId: id, agentRow, agentName: "fixture", body, messages,
      useModel: "fixture", isCanvasInternalWorkflow: false, loadProfileContext: async () => "", loadSkills: async () => null });
  }
  const all = await compose(card.id, card.id);
  assert.equal(all.agentMaxContextRounds, 0);
  assert.equal(all.agentMaxContextTokens, 0);
  assert.deepEqual(all.finalMessages.filter(m => m.role !== "system").map(m => m.content), messages.map(m => m.content));
  for (const [id, savedId] of [[card.id, "other"], ["other", "other"], [STORY_DIRECTOR_MOVIE_AGENT_ID, STORY_DIRECTOR_MOVIE_AGENT_ID]]) {
    const capped = await compose(id, savedId);
    assert.equal(capped.agentMaxContextRounds, 24);
    assert.equal(capped.agentMaxContextTokens, 32768);
    assert.ok(capped.finalMessages.length < 61);
  }
  const configured = await compose(card.id, card.id, 8, 16000);
  assert.equal(configured.agentMaxContextRounds, 8);
  assert.equal(configured.agentMaxContextTokens, 16000);
}

async function main() {
  await verifyContext();
  await verifyActivity(false);
  await verifyActivity(true);
  for (const phase of ["begin", "reasoning", "text", "next", "finish", "complete"] as const) {
    assert.equal(await exercise(true, phase), await exercise(false, phase));
  }
  console.log("PASS: 24 script boundaries, 14 proxy cases, 5 context scenarios, no requests to external services");
}
main().catch(error => { console.error(error); process.exitCode = 1; });

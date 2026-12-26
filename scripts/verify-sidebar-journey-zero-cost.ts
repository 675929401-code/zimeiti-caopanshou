import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createComposerDrafts } from "../src/contexts/composer-drafts";
import { initialState, reducer } from "../src/contexts/chat-reducer";
import { removeStoredConversation } from "../src/contexts/conversation-removal";
import type { Conversation } from "../src/types/coze";

const a = createComposerDrafts();
const b = createComposerDrafts();
const draft = { text: "未发送", images: [{ key: "123", name: "参考", url: "/test.jpg" }], editingMessageId: "msg" };
a.put("one", draft);
const firstIndex = a.getIndex();
a.put("one", { ...draft, text: "继续输入" });
assert.equal(a.getIndex(), firstIndex, "typing must not re-render every sidebar item");
assert.equal(b.get("one").text, "", "different login");
assert.equal(a.get("two").text, "", "different conversation");
a.move("one", "stored");
assert.equal(a.get("one").text, "");
assert.equal(a.get("stored").images[0].key, "123");
assert.equal(a.get("stored").editingMessageId, "msg");
a.clear("stored");
assert.equal(a.getIndex().size, 0);

const conversation: Conversation = {
  id: "fixture", agentId: "agent", agentName: "", agentIconUrl: "", botId: null,
  title: "", lastMessage: "测试", createdAt: 10, updatedAt: 50, lastMessageTime: 50, messages: [],
};
for (const timestamp of [20, 50, 70]) {
  const next = reducer({ ...initialState, conversations: [conversation] }, {
    type: "SET_MESSAGES_FOR_CONVERSATION",
    payload: { conversationId: "fixture", messages: [{ id: "reply", role: "assistant", content: "回复", timestamp }] },
  });
  const row = next.conversations[0];
  assert.equal(row.lastMessage, "回复");
  assert.equal(row.updatedAt, Math.max(50, timestamp));
  assert.equal(row.lastMessageTime, row.updatedAt);
}
const sidebar = readFileSync("src/components/app-sidebar.tsx", "utf8");
assert.ok(sidebar.includes('if (!shortcuts || memberPermission.status !== "ready") return [];'));
assert.ok(sidebar.includes('aria-busy={navigationPending}'));
assert.ok(sidebar.includes('if (permissionFailed) void memberPermission.refresh();'));
assert.ok(sidebar.includes('aria-current={isShortcutActive ? "page" : undefined}'));
assert.ok(sidebar.includes('pathname === "/" && state.view === "marketplace"'));
const ctx = readFileSync("src/contexts/app-context.tsx", "utf8");
const select = ctx.slice(ctx.indexOf("const selectConversation ="), ctx.indexOf("const deleteConversation ="));
assert.match(select, /loadMessagesForConversation\(/u);
assert.doesNotMatch(select, /syncConversationToServer\(|fetch\(/u);
const deletion = ctx.slice(ctx.indexOf("const deleteConversation ="), ctx.indexOf("const deleteMessage ="));
assert.match(deletion, /await removeStoredConversation[\s\S]+?dispatch\(\{ type: "DELETE_CONVERSATION"/u);
assert.match(deletion, /pendingSendConversationIdsRef[\s\S]*streamingConvIdsRef/u);

async function verifyRemoval() {
  const original = global.fetch;
  const calls: string[] = [];
  let ok = true;
  let active = true;
  let expired = false;
  global.fetch = async (url, request) => {
    assert.equal(request?.method, "DELETE");
    assert.equal(new Headers(request.headers).get("Authorization"), "Bearer fixture");
    calls.push(String(url));
    if (expired) active = false;
    return Response.json({ success: ok }, { status: ok ? 200 : 503 });
  };
  try {
    const remove = (id: string, source: string) => removeStoredConversation(id, "fixture", () => active, source);
    assert.equal(await remove("local_42", "llm"), true);
    assert.deepEqual(calls.splice(0), ["/api/conversations/history?id=local_42"]);
    assert.equal(await remove("persisted", "llm"), true);
    assert.deepEqual(calls.splice(0), ["/api/conversations/history?id=persisted"]);
    assert.equal(await remove("session/a", "coze"), true);
    assert.deepEqual(calls.splice(0), ["/api/conversations/session%2Fa", "/api/conversations/history?id=session%2Fa"]);
    ok = false;
    assert.equal(await remove("session", "coze"), false);
    assert.deepEqual(calls.splice(0), ["/api/conversations/session"]);
    assert.equal(await remove("local_bad", "llm"), false);
    assert.equal(calls.splice(0).length, 1);
    ok = true;
    expired = true;
    assert.equal(await remove("session", "coze"), false);
    assert.equal(await remove("other", "llm"), false);
    assert.deepEqual(calls.splice(0), ["/api/conversations/session"]);
  } finally {
    global.fetch = original;
  }
}
verifyRemoval().then(() => console.log("PASS drafts, identity, timestamps, read-only navigation and simulated removal"))
  .catch(error => { console.error(error); process.exitCode = 1; });

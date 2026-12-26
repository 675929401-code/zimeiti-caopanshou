import { isLocalConvId } from "./chat-utils";

// The upstream proxy checks local ownership. Keep that row until the proxy finishes.
export async function removeStoredConversation(id: string, token: string, current: () => boolean, source?: string) {
  const remove = (path: string) => fetch(path, {
    method: "DELETE", headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(12000),
  });
  const key = encodeURIComponent(id);
  if (!token || !current()) return false;
  if (!isLocalConvId(id) && (source === "coze" || source === "coze_coding")) {
    const upstream = await remove("/api/conversations/" + key);
    if (!upstream.ok) return false;
    const reply = await upstream.json();
    if ((reply.code !== 0 && reply.success !== true) || !current()) return false;
  }
  const result = await remove("/api/conversations/history?id=" + key);
  return result.ok && (await result.json()).success === true && current();
}

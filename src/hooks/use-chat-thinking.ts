"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { safeGetItem } from "@/lib/safe-storage";

type Preference = { value: boolean; stored: boolean };
type Scope = { agentId: string; token: string };

// Settings belong to one account and agent. A late read or save from the
// previous conversation must never change the controls of the next one.
export function useChatThinking(agentId: string | null | undefined, authToken: string | null | undefined) {
  const token = authToken || safeGetItem(STORAGE_KEYS.AUTH_TOKEN) || "";
  const scope = useMemo<Scope | null>(() => agentId && !agentId.startsWith("__") && token
    ? { agentId, token } : null, [agentId, token]);
  const [state, setState] = useState<{ scope: Scope; preference: Preference | null; saving: boolean } | null>(null);
  const current = state?.scope === scope ? state : null;
  const pendingWrite = useRef<Scope | null>(null);
  const active = useRef<Scope | null>(null);
  const url = "/api/user-preferences?scope=agent&target_id=" + encodeURIComponent(agentId || "") + "&key=deep_thinking";

  useEffect(() => {
    active.current = scope;
    if (!scope) { setState(null); return; }
    let disposed = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    void fetch(url, {
      headers: { Authorization: `Bearer ${scope.token}` }, cache: "no-store", signal: controller.signal,
    }).then(async res => res.ok ? await res.json() : null).catch(() => null).then(data => {
      if (disposed || active.current !== scope) return;
      const preference = typeof data?.value === "boolean" ? { value: data.value, stored: data.stored === true } : null;
      // An optimistic toggle (even a completed one) supersedes the initial GET.
      setState(old => old?.scope === scope ? old : { scope, preference, saving: false });
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      active.current = null;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [scope, url]);

  async function save(reset: boolean) {
    if (!scope || active.current !== scope || pendingWrite.current === scope) return;
    const previous = current?.preference ?? null;
    const next = !previous?.value;
    pendingWrite.current = scope;
    setState({ scope, preference: reset ? previous : { value: next, stored: true }, saving: true });
    try {
      const response = await fetch(reset ? url : "/api/user-preferences", {
        method: reset ? "DELETE" : "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${scope.token}` },
        body: reset ? undefined : JSON.stringify({ scope: "agent", target_id: scope.agentId, key: "deep_thinking", value: next }),
      });
      const data = response.ok ? await response.json() : null;
      if (typeof data?.value !== "boolean") throw new Error("PREFERENCE_SAVE_FAILED");
      if (active.current !== scope) return;
      setState({ scope, preference: { value: data.value, stored: !reset }, saving: false });
      toast.success(reset ? "已恢复为智能体默认设置" : data.value ? "下一条消息将请求深度思考" : "下一条消息将使用通道的非思考或默认模式");
    } catch {
      if (active.current !== scope) return;
      setState({ scope, preference: previous, saving: false });
      toast.error(reset ? "恢复默认失败，请稍后重试" : "深度思考偏好保存失败，请稍后重试");
    } finally {
      if (pendingWrite.current === scope) pendingWrite.current = null;
    }
  }
  return {
    preference: current?.preference ?? null,
    loading: !!scope && !current,
    saving: !!current?.saving,
    toggle: () => save(false),
    reset: () => save(true),
  };
}

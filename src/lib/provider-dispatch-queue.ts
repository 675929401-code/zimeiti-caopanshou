import { createHash, randomInt, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { getSupabaseAdminClient } from "@/storage/database/supabase-client";

type Scope = "global" | "provider" | "channel" | "model" | "member";
export type DispatchRequest = {
  provider: string;
  channel: string;
  model: string;
  memberId: string;
  videoTask?: string;
  signal?: AbortSignal;
  waitMs?: number;
};
export type DispatchLease = {
  leaseId: string;
  expiresAt: number;
  release(remote?: boolean): Promise<void>;
  cooldown?(seconds?: number): Promise<void>;
};
export type DispatchReply = { state: string; retry?: number; scope?: Scope };
type DispatchRpc = (op: string, ticket: string, spec?: Record<string, unknown>) => Promise<DispatchReply>;
const digest = (key: string) => createHash("sha256").update(key).digest("hex");
const cap = (raw: unknown, fallback: number, max = 1000) => {
  const size = Number(raw);
  return Number.isSafeInteger(size) && size > 0 ? Math.min(max, size) : fallback;
};

// Adapter names and model configuration IDs are not separate upstream accounts.
// Collapse paths and variants; use the stable vendor scope across model kinds.
export function dispatchSpec(input: DispatchRequest, env: NodeJS.ProcessEnv = process.env) {
  let host = input.provider.trim().toLowerCase();
  try { host = new URL(input.channel).hostname.toLowerCase(); } catch { /* Non-URL adapter. */ }
  const vendor = host === "n.lconai.com" || host === "s.lconai.com" ? "lconai.com"
    : /^(?:(?:www|api)\.)?toapis\.(?:com|cn)$/.test(host) ? "toapis.com" : host;
  if (!vendor || !input.memberId || !input.model) throw new Error("INVALID_DISPATCH_BINDING");
  const vendorCap = cap(env.PROVIDER_ADMISSION_PROVIDER_LIMIT, vendor === "voice" ? 4 : 6);
  return {
    member: digest(input.memberId), upstream: vendor,
    channel: digest(host), model: digest(vendor + "/" + input.model.trim().toLowerCase()),
    video: input.videoTask,
    globalCap: cap(env.PROVIDER_ADMISSION_GLOBAL_LIMIT, 32),
    vendorCap, channelCap: cap(env.PROVIDER_ADMISSION_CHANNEL_LIMIT, vendorCap),
    modelCap: cap(env.PROVIDER_ADMISSION_MODEL_LIMIT, 4),
    memberCap: cap(env.PROVIDER_ADMISSION_MEMBER_LIMIT, 3, 64),
    wait: Math.ceil(cap(input.waitMs ?? env.PROVIDER_ADMISSION_WAIT_MS, 45000, 120000) / 1000),
  };
}

export function retrySeconds(header: string | null, now = Date.now()) {
  if (!header?.trim()) return 5;
  const s = /^\d+$/.test(header.trim()) ? Number(header) : (Date.parse(header) - now) / 1000;
  return Number.isFinite(s) ? Math.min(3600, Math.max(1, Math.ceil(s))) : 5;
}

export class DispatchTimeout extends Error {
  constructor(readonly scope: Scope, readonly seconds: number) { super("DISPATCH_QUEUE_BUSY"); }
}

const rpc: DispatchRpc = async (op, ticket, spec = {}) => {
  const { data, error } = await getSupabaseAdminClient().rpc("provider_dispatch_v1", {
    p_op: op, p_ticket: ticket, p_spec: spec,
  }).abortSignal(AbortSignal.timeout(5000));
  if (error || !data || typeof data.state !== "string") throw new Error("DISPATCH_STATE_UNAVAILABLE");
  return data as DispatchReply;
};

// Only the database scheduling operations can repeat. No provider callback or
// chargeable payload is entrusted to the scheduler.
export async function enterDispatchQueue(input: DispatchRequest, call: DispatchRpc = rpc): Promise<DispatchLease> {
  const spec = dispatchSpec(input);
  const ticket = randomUUID();
  const deadline = Date.now() + spec.wait * 1000;
  const close = async (remote: boolean) => {
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await call(remote ? "detach" : "release", ticket)).state === "released") return;
      } catch { /* transient close failure, only this ticket can be removed */ }
      if (attempt === 2) throw new Error("DISPATCH_RELEASE_UNCONFIRMED");
      await wait(40 * (attempt + 1));
    }
  };
  input.signal?.throwIfAborted();
  try {
    let result = await call("join", ticket, spec);
    let round = 0;
    while (result.state !== "active") {
      const remaining = deadline - Date.now();
      if (result.state === "full" || result.state === "expired" || remaining <= 0
          || (result.retry && result.retry * 1000 >= remaining)) {
        throw new DispatchTimeout(result.scope || "channel", result.retry || 2);
      }
      if (result.state !== "waiting") throw new Error("DISPATCH_STATE_UNAVAILABLE");
      const delay = result.retry ? Math.min(result.retry * 1000, 3000) : Math.min(900, 120 + 75 * round++);
      await wait(Math.min(remaining, delay + randomInt(10, 100)), undefined, { signal: input.signal });
      if (Date.now() >= deadline) throw new DispatchTimeout("channel", 2);
      result = await call("poll", ticket);
    }
    input.signal?.throwIfAborted();
    if (Date.now() >= deadline) throw new DispatchTimeout("channel", 2);
  } catch (error) {
    await close(false).catch(() => undefined);
    throw error;
  }

  let expiresAt = Date.now() + 120000;
  let closing: Promise<void> | undefined;
  const heartbeat = setInterval(() => {
    void call("renew", ticket).then(result => {
      if (result.state === "active") expiresAt = Date.now() + 120000;
      else clearInterval(heartbeat);
    }).catch(() => console.warn("[Dispatch] renewal not confirmed"));
  }, 30000);
  heartbeat.unref?.();
  return {
    leaseId: ticket,
    get expiresAt() { return expiresAt; },
    async cooldown(seconds = 5) {
      await call("cooldown", ticket, { seconds }).catch(() => console.warn("[Dispatch] cooldown not confirmed"));
    },
    release(remote = false) {
      clearInterval(heartbeat);
      return closing ??= close(remote);
    },
  };
}

import { createHash } from "node:crypto";
import { resolveProviderSecret } from "@/lib/provider-secret";

type FlowRow = { protocol_type?: unknown; model_name?: unknown; api_endpoint?: unknown; api_key?: unknown; api_protocol_config?: unknown };

async function readFlowDirectory(model: FlowRow, apiKey: string, retryTimeout = false): Promise<Set<string> | null> {
  const origin = "https://token.secure-skill.com";
  if (![origin, origin + "/", origin + "/v1", origin + "/v1/"].includes(String(model.api_endpoint))) return null;
  try {
    const response = await fetch(origin + "/v1/models", {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3500),
      headers: { Accept: "application/json", Authorization: "Bearer " + apiKey },
    });
    const reader = response.body?.getReader();
    if (!reader) return null;
    try {
      if (response.status !== 200) return null;
      let bytes = 0, text = "";
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1_048_576) return null;
        text += decoder.decode(value, { stream: true });
      }
      const listing = JSON.parse(text + decoder.decode());
      const models = listing?.data;
      if (!Array.isArray(models) || !models.length || listing.success === false || listing.error || listing.next_page_token || listing.has_more || listing.next || listing.next_cursor
        || Number(listing.total) > models.length || !models.every(row => typeof row?.id === "string" && row.id.trim())) return null;
      const ids = new Set(models.map(row => row.id.trim().toLowerCase()));
      return ids;
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  } catch (error) {
    // One bounded retry on a display GET only. Never retry authorization
    // failures, rate limits, a submit, or an original order lookup.
    if (retryTimeout && (error as { name?: string } | null)?.name === "TimeoutError") {
      return readFlowDirectory(model, apiKey);
    }
    return null;
  }
}

// These are literal G14 /jobs identifiers. Do not infer removals for other
// groups, aliases or protocols from names that happen to look similar.
const g14Veo = new Set([
  "veo_fast", "veo_quan", "veo_3_1_i2v_s", "veo_3_1_i2v_s_fast_fl",
  "veo_3_1_r2v", "veo_3_1_r2v_fast", "veo_3_1_t2v", "veo_3_1_t2v_fast",
  "veo_lite", "veo_3_1_i2v_lite", "veo_3_1_interpolation_lite", "veo_3_1_t2v_lite",
]);

function isGroupVeo(model: FlowRow) {
  const config = model.api_protocol_config as Record<string, unknown> | null;
  return String(config?.provider_group_id) === "14" && g14Veo.has(String(model.model_name));
}

function flowAvailability(model: FlowRow, ids: Set<string> | null) {
  const name = String(model.model_name).toLowerCase();
  if (!ids) return "DIRECTORY_UNCONFIRMED";
  if (ids.has(name)) return "";
  if (name === "omni" && ids.has("omni-1.2-flash")) return "LEGACY_ALIAS_UNAVAILABLE";
  // A directory with no corroborating family members could be a partial view.
  if (isGroupVeo(model) && [...ids].filter(id => g14Veo.has(id)).length >= 2) return "GROUP_MODEL_UNAVAILABLE";
  return "MODEL_NOT_LISTED";
}

export function flowAdmissionMessage(code?: string) {
  if (code === "LEGACY_ALIAS_UNAVAILABLE") return "当前分组未列出旧版 Omni，请手动改选 Omni 1.2 Flash 或其他型号并核对时长和价格";
  if (code === "GROUP_MODEL_UNAVAILABLE") return "当前分组未列出此型号，请刷新目录或手动改选其他型号并核对价格";
  return "";
}

// A cached display result is never used to reject a new submission.
export async function freshFlowAdmissionMessage(model: FlowRow, apiKey: string) {
  if (model.protocol_type !== "secure_skill_flow_jobs" || !apiKey
    || (model.model_name !== "omni" && !isGroupVeo(model))) return "";
  return flowAdmissionMessage(flowAvailability(model, await flowDirectory(model, apiKey, true)));
}

const catalogChecks = new Map<string, {until: number; data: Promise<Set<string> | null>}>();
async function flowDirectory(model: FlowRow, secret: string, fresh: boolean) {
  const key = createHash("sha256").update(String(model.api_endpoint)).update("\0").update(secret).digest("hex");
  const now = Date.now();
  for (const [id, item] of catalogChecks) if (item.until <= now) catalogChecks.delete(id);
  let entry = catalogChecks.get(key);
  if (!entry || fresh) {
    entry = { until: now + 60_000, data: readFlowDirectory(model, secret, !fresh) };
    catalogChecks.set(key, entry);
  }
  const ids = await entry.data;
  if (!ids && catalogChecks.get(key) === entry) catalogChecks.delete(key);
  return ids;
}

export async function storyboardFlowListing(model: FlowRow) {
  if (model.protocol_type !== "secure_skill_flow_jobs" || typeof model.model_name !== "string") return "";
  try {
    const secret = resolveProviderSecret(String(model.api_key || ""));
    if (!secret) return "";
    return flowAvailability(model, await flowDirectory(model, secret, false));
  } catch {
    // A read failure is not evidence of removal.
    return "DIRECTORY_UNCONFIRMED";
  }
}

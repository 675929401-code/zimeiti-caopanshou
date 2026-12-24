const relayChannels: Record<string, { name: string; letter: string }> = {
  "token.secure-skill.com": { name: "Secure Skill", letter: "A" },
  "s.lconai.com": { name: "LC", letter: "B" },
  "n.lconai.com": { name: "LC", letter: "B" },
  "gaorui.cc": { name: "高端平台", letter: "C" },
  "api.toapis.com": { name: "ToAPIs", letter: "D" },
  "toapis.com": { name: "ToAPIs", letter: "D" },
  "api.toapis.cn": { name: "ToAPIs", letter: "D" },
  "toapis.cn": { name: "ToAPIs", letter: "D" },
  "pro.nat6.net": { name: "算力橙", letter: "E" },
};

export function modelRelayChannelLetter(host: string) {
  return Object.hasOwn(relayChannels, host) ? relayChannels[host].letter : "";
}

/** Admin-only connection identity; never infer official access from a model name. */
export function modelConnectionSummary(endpoint: string, config?: Record<string, unknown>) {
  let host = "";
  try { host = new URL(endpoint).hostname.toLowerCase(); } catch { /* Incomplete draft. */ }
  const official: Record<string, string> = {
    "visual.volcengineapi.com": "火山引擎", "ark.cn-beijing.volces.com": "火山方舟",
    "dashscope.aliyuncs.com": "阿里云", "dashscope-intl.aliyuncs.com": "阿里云国际",
    "api.deepseek.com": "DeepSeek", "open.bigmodel.cn": "智谱",
    "api.openai.com": "OpenAI", "api.anthropic.com": "Anthropic",
  };
  const relay = Object.hasOwn(relayChannels, host) ? relayChannels[host] : undefined;
  const group = String(
    config?.connection_group
      || config?.channel_group
      || config?.provider_group_name
      || config?.provider_channel
      || config?.group_name
      || config?.provider_group_id
      || config?.group_id
      || "",
  ).trim();
  if (official[host]) return { kind: "official", label: "官方直连", provider: official[host], host, group: "官方账户权限" };
  if (host === "autodl.art" || host === "www.autodl.art") return { kind: "hosted", label: "托管服务", provider: "AutoDL", host, group: group || "工作流分组" };
  if (["127.0.0.1", "localhost", "[::1]"].includes(host)) return { kind: "selfhost", label: "自部署", provider: host, host, group: group || "独立实例" };
  const provider = relay ? relay.name + " · 渠道" + relay.letter
    : host === "api.vectorengine.ai" ? "向量引擎" : host || "未填写接口";
  return { kind: host ? "relay" : "unconfigured", label: host ? "中转渠道" : "待配置", provider, host, group: group || "分组待核对" };
}

/** Preserve prices such as 0.495; a card must not disguise the stored amount. */
export function formatModelPrice(value: unknown): string {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "待配置";
  return Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 8, useGrouping: false });
}

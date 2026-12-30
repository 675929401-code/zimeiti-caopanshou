// Account-scoped, per-output-second SKUs on 算力橙. H3 uses a separate upload protocol.
export const JIMENG_TASKS = "/api/v3/contents/generations/tasks";
export const JIMENG_MIN_SECONDS = 4;

function jimengDurations(max: number) {
  return {
    min_duration: JIMENG_MIN_SECONDS, min_submit_duration: JIMENG_MIN_SECONDS,
    max_duration: max, duration_step: 1,
    duration_options: Array.from({ length: max - JIMENG_MIN_SECONDS + 1 }, (_, i) => i + JIMENG_MIN_SECONDS),
  };
}

// Read-time upgrade for the original legacy preset only. A customized duration
// list, a different group, billing unit or path must keep its operator limits.
export function withJimengWorkspaceDurations<T extends Record<string, unknown>>(row: T): T {
  if (row.protocol_type !== "newapi_video") return row;
  const tier = jimengTier(row.api_endpoint, row.model_name);
  const c = row.api_protocol_config as Record<string, unknown> | null;
  if (!tier || !c || c.channel_group !== "jimeng" || c.connection_group !== "jimeng"
    || c.billing_unit !== "output_second" || c.provider_billing_unit !== "output_second"
    || c.resolution !== tier.resolution || c.submit_path !== JIMENG_TASKS
    || c.poll_path !== JIMENG_TASKS + "/{id}" || c.supports_duration !== true
    || c.default_duration !== 10 || Number(row.duration_seconds) !== 10 || Number(row.max_duration) !== tier.max
    || c.max_duration !== tier.max || c.min_duration !== 8 || c.min_submit_duration !== 8 || c.duration_step !== 1
    || !Array.isArray(c.duration_options) || c.duration_options.length !== tier.max - 7
    || !c.duration_options.every((value, index) => value === index + 8)) return row;
  return { ...row, api_protocol_config: { ...c, ...jimengDurations(tier.max) } };
}

export function jimengTier(endpoint: unknown, name: unknown) {
  let url: URL;
  try { url = new URL(String(endpoint)); } catch { return null; }
  if (url.origin !== "https://pro.nat6.net" || !/^\/(?:v1\/?)?$/.test(url.pathname)
    || url.search || url.hash || url.username || url.password) return null;
  const match = /^seedance(2\.0(?:-fast|-mini)?|2\.5(?:-flash)?)-(480p|720p|1080p)-按秒$/u.exec(String(name));
  if (!match || (match[2] === "1080p" && match[1].includes("-"))) return null;
  return { resolution: match[2], max: match[1].startsWith("2.5") ? 30 : 15 };
}

export function relayTier(endpoint: unknown, name: unknown) {
  const tier = jimengTier(endpoint, name);
  if (tier) return { ...tier, h3: false, protocol: "newapi_video", group: "jimeng", unit: "output_second" };
  if ((name === "MiniMax-H3 768P" || name === "MiniMax-H3 2K")
    && /^https:\/\/pro\.nat6\.net(?:\/v1)?\/?$/i.test(String(endpoint))) {
    return { resolution: name.endsWith("2K") ? "2K" : "768p", max: 10, h3: true,
      protocol: "suanlicheng_video", group: "default", unit: "per_use" };
  }
  return null;
}

export function suanlichengVideoDefaults(row: Record<string, unknown>) {
  const tier = relayTier(row.api_endpoint, row.model_name);
  if (!tier) return null;
  const { resolution, max } = tier;
  const cost = Number(row.cost_price), sale = Number(row.cost_per_use ?? row.price_per_use);
  const config = row.api_protocol_config as Record<string, unknown> | undefined;
  if (tier.h3) return {
    protocol_type: tier.protocol, requires_image: true, supports_image_input: true,
    duration_seconds: 10, max_duration: 10,
    api_protocol_config: {
      ...config, connection_group: tier.group, channel_group: tier.group,
      billing_unit: tier.unit, provider_billing_unit: tier.unit,
      duration_options: [10], frames_by_duration: { 10: 243 }, min_duration: 10, max_duration: 10,
      min_submit_duration: 10, default_duration: 10, supports_duration: false,
      resolution_options: [resolution], resolution, default_resolution: resolution,
      resolution_prices: { [resolution]: sale }, resolution_cost_prices: { [resolution]: cost },
      submit_path: "/v1/h3/videos/generations", poll_path: "/v1/h3/videos/generations/{id}",
      min_reference_images: 1, max_reference_images: 1, workflow_input_mode: "flexible_image",
      supports_audio_reference: resolution === "768p", reject_degraded_output: true,
    },
  };
  return {
    protocol_type: "newapi_video", requires_image: false, supports_image_input: true,
    duration_seconds: 10, max_duration: max,
    api_protocol_config: {
      ...config, connection_group: "jimeng", channel_group: "jimeng",
      billing_unit: "output_second", provider_billing_unit: "output_second",
      resolution_options: [resolution], default_resolution: resolution, resolution,
      resolution_prices: { [resolution]: sale }, resolution_cost_prices: { [resolution]: cost },
      submit_path: JIMENG_TASKS, poll_path: JIMENG_TASKS + "/{id}", poll_style: "get",
      request_format: "json", task_id_path: "id", status_path: "status", video_url_path: "content.video_url",
      supports_duration: true, ...jimengDurations(max), default_duration: 10,
      workflow_input_mode: "flexible_image", supports_prompt: true, supports_image_input: true,
      min_reference_images: 0, max_reference_images: 1, supports_first_last_frame: false,
      max_reference_audios: 0, supports_audio_input: false, supports_source_video_input: false,
      aspect_ratios: ["16:9", "9:16", "1:1"], persist_result_immediately: true,
    },
  };
}

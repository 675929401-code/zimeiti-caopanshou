import { withJimengWorkspaceDurations } from "./suanlicheng-jimeng";

// Only widen the relay's original preset grids. Never change a custom
// contract, a same-name model in a different group or a historical order.
// https://token.secure-skill.com/docs (Grok 1.5, Omni Flash and Magi 2)
export function withVideoWorkspaceDurations<T extends Record<string, unknown>>(row: T): T {
  const c = row.api_protocol_config as Record<string, unknown> | null;
  if (row.protocol_type === "secure_skill_grok_video" || row.protocol_type === "secure_skill_flow_jobs") {
    const grok = row.protocol_type === "secure_skill_grok_video";
    const group = grok ? 72 : 14;
    const min = grok ? 1 : 3;
    if (!c || !(grok ? /^grok-imagine-video-1\.5(?:-preview)?$/u.test(String(row.model_name)) : row.model_name === "omni-1.2-flash")
      || !/^https:\/\/token\.secure-skill\.com\/?$/u.test(String(row.api_endpoint))
      || Number(c.provider_group_id) !== group || c.provider_channel !== "secure-skill:" + group
      || c.billing_unit !== "output_second" || (c.provider_billing_unit != null && c.provider_billing_unit !== c.billing_unit)
      || c.capability_contract_verified !== true || c.submit_path !== (grok ? "/openai/v1/videos" : "/v1/jobs")
      || c.poll_path !== (grok ? "/v1/videos/{id}" : "/v1/jobs/{id}")
      || c.default_resolution !== "720p" || !Array.isArray(c.resolution_options)
      || c.resolution_options.join(",") !== "720p,1080p"
      || Number(row.max_duration) !== 15 || c.max_duration !== 15 || c.duration_step !== 1
      || c.min_duration !== 8 || c.min_submit_duration !== 8 || !Array.isArray(c.duration_options)
      || c.duration_options.length !== 8 || !c.duration_options.every((v, i) => v === i + 8)) return row;
    return { ...row, api_protocol_config: { ...c, min_duration: min, min_submit_duration: min,
      duration_options: Array.from({ length: 16 - min }, (_, i) => i + min),
    } };
  }
  if (row.protocol_type !== "secure_skill_video") return withJimengWorkspaceDurations(row);
  const perUse = row.model_name === "magi-2-times";
  if (!c || (!perUse && row.model_name !== "magi-2")
    || !/^https:\/\/token\.secure-skill\.com\/?$/u.test(String(row.api_endpoint))
    || !(perUse ? [74] : [74, 75]).includes(Number(c.provider_group_id))
    || c.provider_channel !== "secure-skill:" + c.provider_group_id
    || c.billing_unit !== (perUse ? "per_use" : "output_second")
    || (c.provider_billing_unit != null && c.provider_billing_unit !== c.billing_unit)
    || c.capability_contract_verified !== true || c.submit_path !== "/v1/videos" || c.poll_path !== "/v1/videos/{id}"
    || c.default_resolution !== "1080p" || !Array.isArray(c.resolution_options)
    || c.resolution_options.length !== 1 || c.resolution_options[0] !== "1080p"
    || Number(row.max_duration) !== 30 || c.max_duration !== 30 || c.duration_step !== 1
    || (c.min_duration !== 8 && c.min_duration !== 5) || c.min_submit_duration !== c.min_duration) return row;
  const min = c.min_duration;
  if (!Array.isArray(c.duration_options) || c.duration_options.length !== 31 - min
    || !c.duration_options.every((v, i) => v === i + min)) return row;
  return { ...row, api_protocol_config: { ...c, min_duration: 5, min_submit_duration: 5,
    duration_options: Array.from({ length: 26 }, (_, i) => i + 5),
    ...(perUse ? { variable_per_use_duration: true } : {}),
  } };
}

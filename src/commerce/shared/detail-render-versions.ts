import type { DetailConfig, DetailRow } from '../server/detail-set-schema';

// Keep the chosen UI values, including "model default". The job records the
// effective quality, which can be a concrete value even when no preset was chosen.
export type DetailRenderChoice = Pick<DetailConfig, 'image_model_id' | 'image_quality'>;

type Version = {
  runId: string;
  runStatus: string;
  row: DetailRow;
  choice?: DetailRenderChoice;
  job?: {
    status: string;
    input: { resolution?: string; format?: string; detailImageQuality?: string };
    assetIds: string[];
  };
};

export function detailOutputMissing(job?:{status:string;assetIds:readonly string[]}){
  return job?.status==='succeeded'&&!job.assetIds.length;
}

function matchesRender(version: Version, current: DetailRow, config: DetailConfig) {
  const { row, job, choice } = version;
  if (job?.status !== 'succeeded' || !job.assetIds[0]) return false;
  if (job.input.resolution?.toUpperCase() !== config.resolution.toUpperCase()
    || job.input.format?.toUpperCase() !== config.output_format) return false;
  if (choice) {
    if ((choice.image_model_id || '') !== (config.image_model_id || '')
      || choice.image_quality !== config.image_quality) return false;
  } else if (config.image_quality && job.input.detailImageQuality !== config.image_quality) {
    // Legacy runs have the actual parameters but no record of the UI selection.
    return false;
  }
  return row.id === current.id && row.module_purpose === current.module_purpose
    && row.aspect_ratio === current.aspect_ratio && row.canvas.size === current.canvas.size
    && row.canvas.reason === current.canvas.reason && row.final_prompt === current.final_prompt
    && row.referenced_image_asset_ids.length === current.referenced_image_asset_ids.length
    && row.referenced_image_asset_ids.every((id, index) => id === current.referenced_image_asset_ids[index]);
}

export function detailVersionState<T extends Version>(
  versions: T[], current: DetailRow | undefined, config: DetailConfig, requestedRunId?: string
) {
  const latest = versions.at(-1);
  if (!latest) throw Error('找不到本屏历史版本');
  const successful = versions.filter(v => v.job?.status === 'succeeded');
  const available = successful.filter(v => !detailOutputMissing(v.job));
  const matching = current ? available.filter(v => matchesRender(v, current, config)) : [];
  const unresolved = versions.findLast(v => v.job
    ? ['queued', 'running', 'processing', 'unknown', 'saving', 'save_failed'].includes(v.job.status)
    : ['running', 'paused'].includes(v.runStatus));
  const explicit = versions.find(v => v.runId === requestedRunId);
  const selected = explicit || unresolved || matching.at(-1) || available.at(-1) || successful.at(-1) || latest;
  const exportId = matching.includes(selected) ? selected.job?.assetIds[0] : undefined;
  return {
    selected, exportId, unresolved, hasSuccess: !!successful.length, missingOutput: detailOutputMissing(selected.job),
    needsUpdate: !!current && !!successful.length && !matching.length,
    matchingRunId: matching.at(-1)?.runId,
  };
}

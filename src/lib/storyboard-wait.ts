// Only successful timings already in this workspace are used. No extra history
// requests, task writes, user identifiers or billable retries are involved.
type ImageTiming = {
  imageModelIdUsed?: string;
  imageStatus: string;
  imageSubmittedAt?: number;
  imageValidatedAt?: number;
  imageClientRequestId?: string;
};
type VideoTiming = {
  id?: string;
  publicModelId?: string;
  modelId?: string;
  durationSeconds?: number;
  status?: string;
  createdAt?: string;
  completedAt?: string;
};

export function storyboardTimings(images: readonly ImageTiming[], videos: readonly VideoTiming[]) {
  const samples = new Map<string, number[]>();
  const seen = new Set<string>();
  function record(key: string, id: string | undefined, start = NaN, end = NaN) {
    const seconds = (end - start) / 1000;
    if (!id || seen.has(id) || !Number.isFinite(seconds) || seconds < 2 || seconds > 3600) return;
    seen.add(id);
    const list = samples.get(key) ?? [];
    list.push(seconds);
    samples.set(key, list);
  }
  for (const card of images) {
    if (card.imageStatus === "done" && card.imageModelIdUsed) {
      record("image:" + card.imageModelIdUsed, card.imageClientRequestId, card.imageSubmittedAt, card.imageValidatedAt);
    }
  }
  for (const task of videos) {
    const model = task.publicModelId || task.modelId;
    if (model && task.durationSeconds && ["completed", "done", "succeeded"].includes(task.status || "")) {
      record("video:" + model + ":" + task.durationSeconds, task.id, Date.parse(task.createdAt || ""), Date.parse(task.completedAt || ""));
    }
  }
  const typical = new Map<string, number>();
  for (const [key, list] of samples) {
    if (list.length < 3) continue;
    list.sort((a, b) => a - b);
    typical.set(key, Math.ceil(list[Math.ceil(list.length * .75) - 1]));
  }
  return typical;
}

export type WaitStage = "queued" | "running" | "confirming" | "delivering";
export type WaitInput = {
  kind: "image" | "video";
  now: number;
  start?: number;
  stage: WaitStage;
  reported?: number;
  typical?: number;
};

function durationText(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? minutes + " 分 " + seconds % 60 + " 秒" : seconds + " 秒";
}

export function storyboardWait({ kind, now, start, stage, reported, typical }: WaitInput) {
  const elapsed = start && start > 0 && Number.isFinite(start) && Number.isFinite(now) && now >= start
    ? Math.floor((now - start) / 1000) : undefined;
  // Rounded upper quartiles for delivered storyboard jobs. They are time
  // budgets for a cold start and never represent measured render percentages.
  const matched = typical !== undefined && Number.isFinite(typical) && typical > 0;
  const budget = matched ? typical : kind === "image" ? 110 : 360;
  const source = matched ? "参考同模型近期完成用时" : "参考分镜同类任务用时，实际时间受排队和规格影响";
  const measured = stage === "running" && typeof reported === "number" && reported > 0 && reported < 100
    ? Math.floor(reported) : undefined;
  const timed = stage === "running" && elapsed !== undefined;
  const overdue = timed && elapsed >= budget;
  let hint = "正在估时";
  if (stage === "confirming") hint = "等待确认回执";
  else if (stage === "queued") hint = "排队时长待定";
  else if (stage === "delivering") hint = "正在接收结果";
  else if (overdue) hint = "已超出预估，仍在等待";
  else if (timed) hint = "预计还需 " + durationText(budget - elapsed);
  return {
    label: elapsed === undefined ? "等待进度" : "已等 " + durationText(elapsed),
    hint, source, measured,
    // A predicted time bar is deliberately indeterminate for assistive tech.
    // Revert to the waiting state when the estimate expires. Only a delivered
    // result ends the wait, even when a provider has already reported 100.
    fill: measured ?? (timed && !overdue ? Math.min(96, Math.floor(100 * elapsed / budget)) : undefined),
  };
}

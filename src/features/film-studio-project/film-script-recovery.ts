import type { JsonValue, ShortDramaProject } from "@/lib/short-drama/contracts";

type Payload = Record<string, JsonValue>;
type PickSide = "mine" | "latest";
export type ScriptPicks = Record<string, PickSide>;
export interface ScriptReviewLine {
  key: string;
  label: string;
  mine: string;
  latest: string;
  kind: "local" | "remote" | "conflict" | "locked";
}

export const SUMMARY_FIELDS = [
  { key: "title", label: "内容标题", multiline: false },
  { key: "protagonist", label: "主角", multiline: false },
  { key: "genre", label: "题材", multiline: false },
  { key: "oneSentence", label: "一句话故事", multiline: true },
  { key: "synopsis", label: "故事梗概", multiline: true },
  { key: "background", label: "故事背景", multiline: true },
  { key: "setting", label: "核心场域", multiline: true },
  { key: "animationStyle", label: "视觉风格", multiline: false },
] as const;

function record(value: unknown): value is Payload {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// jsonb may reorder object keys. Array order and every actual value still matter.
export function sameProjectValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length &&
    a.every((value, index) => sameProjectValue(value, b[index]));
  if (!record(a) || !record(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameProjectValue(a[key], b[key]));
}

export function matchesScriptReceipt(
  project: ShortDramaProject | null, id: string, priorRevision: number, sent: Payload,
): project is ShortDramaProject {
  return !!project && project.id === id && project.revision === priorRevision + 1
    && sameProjectValue(project.sourcePayload, sent);
}

/** A successful cut can advance the project revision while an already generated
 * script is waiting for its receipt. Only those two timeline fields may differ. */
export function matchesOutsideTimeline(a: Payload, b: Payload) {
  const withoutTimeline = (payload: Payload) => {
    const copy = { ...payload };
    delete copy.productionTimeline;
    delete copy.productionTimelineUpdatedAt;
    return copy;
  };
  return sameProjectValue(withoutTimeline(a), withoutTimeline(b));
}

const plain = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : "";
function episodeText(episode: Payload, i: number) {
  return [
    `第 ${plain(episode.episodeNumber) || i + 1} 集 · ${plain(episode.title) || "无标题"}`,
    episode.status === "confirmed" ? "已定稿" : "草稿",
    plain(episode.logline),
    plain(episode.content),
    episode.endingHook ? "结尾钩子 · " + plain(episode.endingHook) : "",
  ].filter(Boolean).join("\n");
}

function episodeList(value: unknown) {
  return Array.isArray(value) && value.every(record) ? value : [];
}

export function scriptText(payload: Payload) {
  const summary = record(payload.summary) ? payload.summary : {};
  return [
    ...SUMMARY_FIELDS.flatMap(({ key, label }) => {
      const value = plain(summary[key]);
      return value ? [label + " · " + value] : [];
    }),
    ...episodeList(payload.episodes).map(episodeText),
  ].join("\n\n");
}

export function downloadScriptText(payload: Payload, filename: string) {
  const text = scriptText(payload);
  if (!text) throw new Error("当前没有可下载的剧本文字。");
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").slice(0, 110) + ".txt";
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

// Only reapply fields edited in this panel. Never copy older timeline, assets,
// request metadata, or unrelated fields into a newer project.
export function planScriptRecovery(base: Payload, draft: Payload, latest: Payload, downstream: boolean) {
  const lines: ScriptReviewLine[] = [];
  const apply: Array<(next: Payload) => void> = [];
  const optional: Array<{ key: string; change: (next: Payload) => void }> = [];
  function compare(key: string, label: string, initial: unknown, mine: unknown, remote: unknown,
    describe: (value: unknown) => string, change: (next: Payload) => void, locked = false) {
    if (sameProjectValue(mine, remote)) return;
    const kind = sameProjectValue(initial, mine) ? "remote"
      : locked ? "locked" : sameProjectValue(initial, remote) ? "local" : "conflict";
    lines.push({ key, label, mine: describe(mine), latest: describe(remote), kind });
    if (kind === "local") apply.push(change);
    if (kind === "conflict") optional.push({ key, change });
  }
  const beforeSummary = record(base.summary) ? base.summary : {};
  const localSummary = record(draft.summary) ? draft.summary : {};
  const newSummary = record(latest.summary) ? latest.summary : {};
  for (const { key, label } of SUMMARY_FIELDS) {
    compare(key, label, beforeSummary[key], localSummary[key], newSummary[key], plain, (next) => {
      next.summary = { ...(record(next.summary) ? next.summary : {}), [key]: localSummary[key] };
    }, latest.summary != null && !record(latest.summary));
  }
  const prior = episodeList(base.episodes), mine = episodeList(draft.episodes), remote = episodeList(latest.episodes);
  const countLabel = (value: unknown) => episodeList(value).map(episodeText).join("\n\n");
  const matchesIndex = (list: Payload[]) => list.length === prior.length && list.every((item, i) =>
    item.episodeNumber === i + 1 && prior[i].episodeNumber === i + 1
      && item.id === prior[i].id && item.episodeId === prior[i].episodeId);
  const aligned = matchesIndex(mine) && matchesIndex(remote)
    && [base.episodes, draft.episodes, latest.episodes].every((v) => Array.isArray(v) && v.length === prior.length);
  if (!aligned) {
    // Never guess which row survived a renumber. Reapply a changed list only to
    // its original baseline. Appending is still allowed after storyboard creation.
    compare("episodes", "分集内容与顺序", base.episodes, draft.episodes, latest.episodes, countLabel, (next) => {
      next.episodes = draft.episodes;
      next.episodeCount = mine.length;
    }, !sameProjectValue(base.episodes, latest.episodes) || (downstream && !prior.every((row, i) => sameProjectValue(row, mine[i]))));
  } else {
    const fields = { title: "标题", logline: "一句话", content: "正文", endingHook: "结尾钩子" };
    for (const [i, local] of mine.entries()) {
      const original = prior[i], current = remote[i];
      if (sameProjectValue(local, current)) continue;
      const label = "第 " + (i + 1) + " 集";
      function replaceIn(next: Payload, changes: Payload) {
        const updated = [...episodeList(next.episodes)];
        updated[i] = { ...updated[i], ...changes };
        next.episodes = updated;
      }
      // A sign-off is tied to the exact text that was read. Never silently
      // confirm a different version or carry an older body over a locked row.
      const statusChanged = [current, local].some((row) =>
        row.status !== original.status || row.confirmedAt !== original.confirmedAt);
      if (statusChanged) {
        compare("episode-" + i, label, original, local, current, (row) => episodeText(row as Payload, i),
          (next) => replaceIn(next, local), !sameProjectValue(original, current)
            || (downstream && (current.status === "confirmed" ||
              Object.keys(fields).some((key) => local[key] !== current[key]))));
        continue;
      }
      for (const [key, field] of Object.entries(fields)) {
        compare("episode-" + i + "-" + key, label + " · " + field, original[key], local[key], current[key],
          plain, (next) => replaceIn(next, { [key]: local[key] }), downstream || current.status === "confirmed");
      }
    }
  }
  return {
    lines,
    resolve(picks: ScriptPicks): Payload | null {
      if (lines.some((line) => line.kind === "locked")) return null;
      const merged = { ...latest };
      for (const change of apply) change(merged);
      for (const { key, change } of optional) {
        if (picks[key] === "mine") change(merged);
        else if (picks[key] !== "latest") return null;
      }
      return merged;
    },
  };
}

// Only coordinate overlapping clicks from tabs on this origin. Server-side
// request IDs and reconciliation remain authoritative after a tab closes.
export function acquireStoryboardDispatch(
  kind: "image" | "video", userId: string, runId: string, cardId: string, locks: LockManager,
): Promise<() => void> {
  const name = JSON.stringify(["storyboard-dispatch", kind, userId, runId, cardId]);
  return new Promise((resolve, reject) => {
    // Never queue a second paid intent to run after the first finishes.
    locks.request(name, { mode: "exclusive", ifAvailable: true }, lock => {
      if (!lock) {
        reject(new Error("另一窗口正在处理本分段，请先查看原任务。本窗口未重复提交。"));
        return;
      }
      return new Promise<void>(release => resolve(release));
    }).catch(() => reject(new Error("暂时无法确认其他窗口的提交状态，请先刷新项目。")));
  });
}

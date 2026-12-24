import { readStoryboardRecovery, writeStoryboardRecovery } from "./storyboard-workspace-recovery";

export type LocalRunChoice = { id: string; savedAt: number; title: string };
const draftPrefix = (scope: string) => scope + ":unsubmitted:";
const draftKey = (scope: string, id: string) => draftPrefix(scope) + encodeURIComponent(id);

// Keep new inputs separate from the project's cloud recovery and conflict slots.
export function readUnsubmittedRun(storage: Storage, scope: string, id: string) {
  if (!scope || !id) return null;
  const draft = readStoryboardRecovery(storage, draftKey(scope, id));
  if (!draft || draft.baseContentFingerprint || draft.run.id !== id) return null;
  return draft;
}

export function listUnsubmittedRuns(storage: Storage, scope: string) {
  const choices: LocalRunChoice[] = [];
  if (!scope) return choices;
  const prefix = draftPrefix(scope);
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const draft = readStoryboardRecovery(storage, key);
    if (!draft || draft.baseContentFingerprint || key !== draftKey(scope, draft.run.id)) continue;
    choices.push({ id: draft.run.id, title: draft.run.title || "未命名项目", savedAt: draft.savedAt });
  }
  return choices.sort((a, b) => b.savedAt - a.savedAt);
}

export function stashUnsubmittedRun(storage: Storage, scope: string, run: Parameters<typeof writeStoryboardRecovery>[2] & { id: string }) {
  if (!scope || !run.id) throw new Error("Missing draft scope");
  writeStoryboardRecovery(storage, draftKey(scope, run.id), run);
}

export function removeUnsubmittedRun(storage: Storage, scope: string, id: string) {
  if (scope && id) storage.removeItem(draftKey(scope, id));
}

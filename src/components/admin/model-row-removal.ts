import { flushSync } from "react-dom";

export type RemovalNotice = { message: string; error?: boolean };
type Target = {
  id: string; type: string; name: string; updatedAt: string;
  authHeaders: Record<string, string>;
  notice: (value: RemovalNotice) => void;
  commit: () => void;
};

// Capture at commit time. If the operator scrolled or switched tabs while the request
// was pending, never move them back to the original click position.
function commitInPlace({ commit, type, id }: Target) {
  const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-model-pool] [data-model-card]"));
  const i = cards.findIndex(el => el.dataset.modelKind === type && el.dataset.modelId === id);
  const row = cards[i];
  const next = cards[i + 1] ?? cards[i - 1];
  const refocus = row && (row.contains(document.activeElement) || document.activeElement === document.body);
  const ancestors: Array<[HTMLElement, number]> = [];
  for (let node = row?.parentElement; node; node = node.parentElement) {
    if (node.scrollTop) ancestors.push([node, node.scrollTop]);
  }
  flushSync(commit);
  if (refocus) (next ?? document.querySelector<HTMLElement>("[data-model-type-filter][aria-pressed=true]"))?.focus({ preventScroll: true });
  for (const [node, top] of ancestors) if (node.scrollTop !== top) node.scrollTop = top;
}

export async function removeModelRow(target: Target) {
  const { id, type, name, updatedAt, authHeaders, notice } = target;
  const params = new URLSearchParams({ model_type: type, id, updated_at: updatedAt });
  const url = "/api/admin/models/remove?" + params;
  const matches = (body: { deleted?: boolean; id?: string; model_type?: string } | null) =>
    body?.deleted === true && body.id === id && body.model_type === type;
  let confirmed = false;
  let checkedAgain = false;
  try {
    const response = await fetch(url, { method: "DELETE", headers: authHeaders, redirect: "error", cache: "no-store" });
    const body = await response.json().catch(() => null);
    confirmed = response.ok && matches(body);
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      notice({ message: typeof body?.error === "string" ? body.error : "删除未完成，请检查权限或模型状态。", error: true });
      return;
    }
  } catch { /* The first request may already have committed. Only read back. */ }
  if (!confirmed) {
    checkedAgain = true;
    try {
      const res = await fetch(url, { headers: authHeaders, cache: "no-store", redirect: "error" });
      confirmed = res.ok && matches(await res.json());
    } catch { /* Never repeat a destructive request after a lost response. */ }
  }
  if (confirmed) {
    commitInPlace(target);
    notice({ message: (checkedAgain ? "已确认删除「" : "已删除「") + name + "」" });
    return;
  }
  notice({ message: "暂时无法确认「" + name + "」的删除结果，请稍后核对。", error: true });
}

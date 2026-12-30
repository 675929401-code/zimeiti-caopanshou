"use client";

import { notifyWorkspaceUpdate } from "@/lib/workspace-updates";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  MARKETPLACE_NAVIGATION_DESTINATIONS,
  validateMarketplaceNavigation,
  type MarketplaceNavigationEntry,
  type MarketplaceNavigationState,
} from "@/lib/marketplace-navigation-version";

const endpoint = "/api/admin/workspace-models/navigation";
const secondary = "rounded-md border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-45";
const primary = "rounded-md bg-[var(--primary)] px-3 py-1.5 text-sm font-semibold text-[var(--primary-foreground)] disabled:opacity-45";
const field = "w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm disabled:opacity-65";

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : "应用广场导航暂不可用，请重新读取版本。";
}

export function MarketplaceNavigationAdminPanel({
  token, canManage, canUnlock, onUnlock, onDirtyChange,
}: {
  token: string;
  canManage: boolean;
  canUnlock: boolean;
  onUnlock?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [state, setState] = useState<MarketplaceNavigationState | null>(null);
  const [entries, setEntries] = useState<MarketplaceNavigationEntry[]>([]);
  const [destination, setDestination] = useState("");
  const [restoreRevision, setRestoreRevision] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const pending = useRef<{ signature: string; requestId: string } | null>(null);
  const baseline = state?.draft ?? state?.published;
  const dirty = Boolean(baseline && JSON.stringify(entries) !== JSON.stringify(baseline.entries));
  const inputsDisabled = !canManage || loading || busy;
  const availableDestinations = MARKETPLACE_NAVIGATION_DESTINATIONS.filter(({ route }) =>
    !entries.some((entry) => entry.route === route));
  const selectedDestination = availableDestinations.find((item) => item.route === destination) ?? availableDestinations[0];
  const blankLabel = entries.some((entry) => !entry.label.trim());

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const read = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.code === "NAVIGATION_MIGRATION_NOT_READY"
        ? "当前数据库尚未启用导航版本存储，启用后才能保存和发布。"
        : data.error || "应用广场导航读取失败。");
    }
    const next = data as MarketplaceNavigationState;
    if (!Array.isArray(next.published?.entries) || !Array.isArray(next.history)) throw new Error("导航版本读回不完整，请重新读取。");
    return next;
  }, [token]);

  const replaceState = useCallback((next: MarketplaceNavigationState) => {
    setState(next);
    setEntries((next.draft ?? next.published).entries);
    setRestoreRevision("");
    setNeedsRefresh(false);
    pending.current = null;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).then((next) => {
      if (!controller.signal.aborted) replaceState(next);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(reason));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [read, replaceState]);

  async function reload() {
    if (dirty && !window.confirm("重新读取会丢弃未保存的修改，确定继续？")) return;
    setLoading(true);
    setError("");
    setStatus("");
    try {
      replaceState(await read());
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }

  async function change(action: "draft" | "publish" | "rollback", targetRevision?: number) {
    if (!state || inputsDisabled || needsRefresh) return;
    const normalizedEntries = action === "draft" ? validateMarketplaceNavigation(entries) : null;
    if (action === "draft" && !normalizedEntries) {
      setError("请填写每一项的导航名称，长度为 1–32 个字符。");
      return;
    }
    if (action !== "draft" && !window.confirm(action === "publish"
      ? "发布已保存的草稿？会员端将自动更新左侧菜单。"
      : "重新发布这一历史版本？会员刷新主站后将看到该版本。")) return;
    setBusy(true);
    setError("");
    setStatus("");
    const data = {
      action, targetRevision, expectedPublishedRevision: state.published.revision,
      expectedDraftRevision: state.draft?.revision ?? 0,
      ...(normalizedEntries ? { entries: normalizedEntries } : {}),
    };
    const signature = JSON.stringify(data);
    const requestId = pending.current?.signature === signature ? pending.current.requestId : crypto.randomUUID();
    pending.current = { signature, requestId };
    let accepted = false;
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, requestId }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) setNeedsRefresh(true);
        throw new Error(result.error || "应用广场导航操作未完成，请重试。");
      }
      accepted = true;
      const next = await read();
      const version = action === "draft" ? next.draft : next.published;
      const expectedEntries = normalizedEntries ?? (action === "publish" ? state.draft?.entries : undefined);
      if (!version || version.revision !== result.receipt?.revision
        || (expectedEntries && JSON.stringify(version.entries) !== JSON.stringify(expectedEntries))) {
        throw new Error("读回的导航版本与提交内容不一致。");
      }
      replaceState(next);
      if (action !== "draft") notifyWorkspaceUpdate("menu");
      const label = action === "draft"
        ? "草稿已保存。发布后会员端会自动更新。"
        : action === "publish" ? "导航已发布并核对版本。会员端将自动更新。"
          : "历史版本已重新发布并核对版本。";
      setStatus(label);
    } catch (reason) {
      if (accepted) setNeedsRefresh(true);
      setError(accepted ? errorMessage(reason) + " 当前修改已保留，请重新读取后核对。" : errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  function update(key: string, changes: Partial<Pick<MarketplaceNavigationEntry, "label" | "enabled">>) {
    setEntries((current) => current.map((entry) => entry.key === key ? { ...entry, ...changes } : entry));
    setStatus("");
  }

  function move(index: number, position: number) {
    setEntries((current) => {
      const ordered = [...current];
      const [entry] = ordered.splice(index, 1);
      ordered.splice(position, 0, entry);
      return ordered;
    });
    setStatus("");
  }

  return (
    <section className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5" data-testid="marketplace-navigation-admin">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">左侧菜单排序</h3>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">选择位置或用箭头调整顺序，保存草稿并发布后生效。广场、对话和各工作台按会员权限展示。带货、漫剧只调整入口位置。</p>
          {state && <p className="mt-2 text-xs text-[var(--muted-foreground)]">当前发布 R{state.published.revision}{state.draft ? " · 已保存草稿 R" + state.draft.revision : ""}{dirty ? " · 有未保存修改" : ""}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} disabled={busy || loading} onClick={() => void reload()}>重新读取版本</button>
        </div>
      </header>
      {status && <p className="mt-3 text-sm text-[var(--primary)]" role="status">{status}</p>}
      {error && <p className="mt-3 text-sm text-[var(--destructive)]" role="alert">{error}</p>}
      {loading && <p className="mt-3 text-sm text-[var(--muted-foreground)]" role="status">正在读取导航版本…</p>}
      {state && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-y border-[var(--border)] py-3">
            {canManage ? <>
              <button type="button" className={secondary} disabled={inputsDisabled || needsRefresh || blankLabel || !dirty} onClick={() => void change("draft")}>保存导航草稿</button>
              <button type="button" className={primary} disabled={inputsDisabled || needsRefresh || dirty || !state.draft} onClick={() => void change("publish", state.draft?.revision)}>发布导航</button>
            </> : canUnlock && onUnlock ? (
              <button type="button" className={primary} onClick={onUnlock}>解锁后编辑导航</button>
            ) : <span className="text-sm text-[var(--muted-foreground)]">当前账号可查看导航，编辑需要模型管理权限。</span>}
          </div>
          {(dirty || state.draft) && <ol className="mt-3 flex flex-wrap gap-2" aria-label="待发布菜单预览" aria-live="polite">
            {entries.filter(entry => entry.enabled).map((entry, i) => <li key={entry.key}
              className="rounded-md bg-[var(--muted)] px-2.5 py-1 text-sm">{i + 1} · {entry.label}</li>)}
          </ol>}
          <details className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">查看当前发布顺序</summary>
            <ol aria-label="当前发布导航" className="flex flex-wrap gap-2 pt-2">
              {state.published.entries.filter(entry => entry.enabled).map(entry => <li key={entry.key} className="rounded-md bg-[var(--card)] px-2.5 py-1 text-sm">{entry.label}</li>)}
            </ol>
          </details>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[660px] table-fixed text-left text-sm">
              <thead className="bg-[var(--muted)] text-[var(--muted-foreground)]">
                <tr><th className="w-[34%] p-2">导航名称</th><th className="p-2">打开页面</th><th className="w-20 p-2">显示</th>{canManage && <th className="w-56 p-2">位置与排序</th>}</tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => (
                  <tr key={entry.key} data-navigation-key={entry.key} className="border-b border-[var(--border)]">
                    <td className="p-2"><input aria-label={"第 " + (index + 1) + " 项导航名称"} value={entry.label} maxLength={32} className={field} disabled={inputsDisabled} onChange={(event) => update(entry.key, { label: event.target.value })} /></td>
                    <td className="p-2"><a href={entry.route} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--primary)] hover:underline" aria-label={"打开 " + entry.label}>打开页面 ↗</a></td>
                    <td className="p-2"><input type="checkbox" aria-label={"显示 " + entry.label} checked={entry.enabled} disabled={inputsDisabled || entry.key === "marketplace"} onChange={(event) => update(entry.key, { enabled: event.target.checked })} /></td>
                    {canManage && <td className="whitespace-nowrap p-2">
                      <select className="mr-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm"
                        aria-label={entry.label + "的菜单位置"} value={index} disabled={inputsDisabled}
                        onChange={event => move(index, Number(event.currentTarget.value))}>
                        {entries.map((_, i) => <option key={i} value={i}>第 {i+1} 位</option>)}
                      </select>
                      <button type="button" aria-label={"上移 " + entry.label} className={secondary} disabled={inputsDisabled || index === 0} onClick={() => move(index, index - 1)}>↑</button>{" "}
                      <button type="button" aria-label={"下移 " + entry.label} className={secondary} disabled={inputsDisabled || index === entries.length - 1} onClick={() => move(index, index + 1)}>↓</button>
                      {!baseline?.entries.some((item) => item.key === entry.key) && (
                        <button type="button" aria-label={"撤销新增 " + entry.label} className="ml-2 text-xs underline" disabled={inputsDisabled} onClick={() => setEntries((current) => current.filter((item) => item.key !== entry.key))}>撤销新增</button>
                      )}
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canManage && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {selectedDestination ? <div className="flex flex-wrap items-center gap-2">
                <select aria-label="可添加的站内页面" className={field + " !w-auto"} value={selectedDestination.route} disabled={inputsDisabled} onChange={(event) => setDestination(event.target.value)}>
                  {availableDestinations.map((item) => <option key={item.route} value={item.route}>{item.label}</option>)}
                </select>
                <button type="button" className={secondary} disabled={inputsDisabled || entries.length >= 40} onClick={() => {
                  setEntries((current) => [...current, { ...selectedDestination, key: "entry_" + crypto.randomUUID(), enabled: true }]);
                  setStatus("");
                }}>添加导航</button>
              </div> : <span className="text-xs text-[var(--muted-foreground)]">站内页面已全部添加。</span>}
              <details>
                <summary className="cursor-pointer text-sm text-[var(--muted-foreground)]">历史版本</summary>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select aria-label="历史版本" className={field + " !w-auto"} value={restoreRevision} disabled={inputsDisabled} onChange={(event) => setRestoreRevision(event.target.value)}>
                    <option value="">选择版本</option>
                    {state.history.filter((version) => version.revision !== state.published.revision).map((version) => (
                      <option key={version.revision} value={version.revision}>{version.revision === 0 ? "R0 初始导航" : "R" + version.revision}</option>
                    ))}
                  </select>
                  <button type="button" className={secondary} disabled={inputsDisabled || needsRefresh || dirty || !restoreRevision} onClick={() => void change("rollback", Number(restoreRevision))}>发布此版本</button>
                </div>
              </details>
            </div>
          )}
        </>
      )}
    </section>
  );
}

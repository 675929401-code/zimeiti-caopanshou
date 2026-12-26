"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { WorkspaceModelSurface } from "@/lib/workspace-model-policy";

import { workspaceCatalogReadbackSource, type WorkspaceCatalogReadbackModel } from "@/lib/workspace-catalog-readback";

type CatalogReadback = { models: WorkspaceCatalogReadbackModel[]; checkedAt: string };

export function WorkspaceCatalogReadback({ surface, token }: {
  surface: WorkspaceModelSurface; token: string;
}) {
  const source = workspaceCatalogReadbackSource(surface);
  const endpoint = source && "/api/admin/workspace-models?readback=" + encodeURIComponent(surface);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<CatalogReadback | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !endpoint) return;
    const controller = new AbortController();
    setResult(null);
    setError("");
    async function read(catalogEndpoint: string) {
      try {
        const response = await fetch(catalogEndpoint, { cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + token } });
        const { models, error } = await response.json();
        if (!response.ok || error || !Array.isArray(models)
          || models.some(model => typeof model?.id !== "string" || typeof model?.displayName !== "string")) {
          throw new Error("目录暂时无法读取");
        }
        if (!controller.signal.aborted) setResult({ models, checkedAt: new Date().toLocaleTimeString("zh-CN", { hour12: false }) });
      } catch {
        if (!controller.signal.aborted) setError("前台目录暂时无法核对，请重试。");
      }
    }
    void read(endpoint);
    return () => controller.abort();
  }, [open, endpoint, token, attempt]);

  if (!source) return null;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger className="rounded-md px-2 py-1.5 text-sm text-[var(--primary)] hover:bg-[var(--accent)]">
      查看前台目录
    </DialogTrigger>
    <DialogContent aria-describedby={undefined} overlayClassName="z-[120]" className="z-[121] max-h-[80vh] overflow-y-auto text-sm">
      <DialogTitle>前台模型目录</DialogTitle>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <a href={source.href} target="_blank" rel="noopener noreferrer" className="text-[var(--primary)] underline">打开前台工作台</a>
        <button type="button" onClick={() => setAttempt(value => value + 1)} className="text-[var(--primary)] underline">重新读取</button>
      </div>
      {error ? <p role="alert" className="mt-2">{error}</p> : !result ? <p role="status" className="mt-2">正在读取前台目录…</p> : <>
        <p className="mt-2 text-xs text-[var(--muted-foreground)]">当前工作台目录返回 {result.models.length} 个模型 · {result.checkedAt}</p>
        {result.models.length ? <ol aria-label="前台模型顺序" className="mt-2 max-h-[50vh] list-decimal space-y-1 overflow-auto pl-6">
          {result.models.map(model => <li key={model.id}>{model.displayName}{model.variantLabel && <span className="ml-1 text-xs text-[var(--muted-foreground)]">{model.variantLabel}</span>}
            {(!model.selectable) && <span className="ml-2 text-xs text-[var(--muted-foreground)]">目录显示为不可用</span>}
          </li>)}
        </ol> : <p className="mt-2">当前目录未返回模型。</p>}
      </>}
    </DialogContent>
  </Dialog>;
}

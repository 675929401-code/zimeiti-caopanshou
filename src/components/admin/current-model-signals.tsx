import { useEffect, useState } from "react";
import type { UnifiedModel } from "../unified-models-tab";
import { catalogRates } from "./model-catalog-display";
import { pricingIssue } from "./model-maintenance";
import s from "./operating-dashboard.module.css";

type Reading = { version: number; review: number; loss: number; incomplete: number; margins: number[] };

function read(models: UnifiedModel[], version: number): Reading {
  const result: Reading = { version, review: 0, loss: 0, incomplete: 0, margins: [] };
  for (const m of models) {
    if (!m.is_active || m.is_hidden || m.dedicated_config || m.setup_issue) continue;
    const rates = catalogRates(m);
    if (pricingIssue(m, rates)) result.review++;
    if (rates.some(r => r.gap !== null && r.gap < 0)) result.loss++;
    if (rates.some(r => r.gap === null || !r.sale)) result.incomplete++;
    for (const r of rates) if (r.gap !== null && r.sale && r.unit === r.saleUnit) result.margins.push(r.gap / r.sale * 100);
  }
  return result;
}

// Separate from date-filtered activity. No prices or diagnostics are requested in the locked / partner views.
export function CurrentModelSignals({token, onOpen}: {token:string; onOpen:()=>void}) {
  const [state,setState] = useState<Reading | null>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/models", {cache:"no-store", headers:{ Authorization: "Bearer " + token },
      signal: AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])})
      .then(async res => {
        const data = await res.json();
        if (!res.ok || data.access?.mode !== "manage" || !Array.isArray(data.models) ||
           !Number.isSafeInteger(data.currentRelease?.version)) throw new Error();
        if (!controller.signal.aborted) setState(read(data.models, data.currentRelease.version));
      })
      .catch(() => { if (!controller.signal.aborted) setState(null); });
    return () => controller.abort();
  },[token]);
  return <div className={s.signals} data-current-model-signals="">
    <strong>当前模型报价{state ? " · v" + state.version : ""}</strong>
    {state ? <>
      <span>待核价 {state.review} 个</span>
      <span data-warning={state.loss > 0 || undefined}>含负价差 {state.loss} 个</span>
      <span>最低档毛利率 {state.margins.length ? Math.min(...state.margins).toFixed(1) + "%" : "—"}</span>
      <small>按全站可选模型同单位报价计算，{state.incomplete} 个模型有不可比档位。未扣优惠和手续费。</small>
    </> : <span role="status">{state === null ? "暂时无法核对当前报价" : "正在读取报价…"}</span>}
    <button type="button" onClick={onOpen}>查看模型资源池 →</button>
  </div>;
}

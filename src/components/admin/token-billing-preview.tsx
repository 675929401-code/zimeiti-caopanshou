"use client";
import {useState} from "react";
import { saleScenario } from "@/lib/sale-scenario";
import { longContextFields } from "@/lib/text-model-pricing";

type Props = {token?: string; input: string; cache: string; output: string; margin: string; writeRate?: string; rounding?: number; tier?: Record<string, unknown>};

export function TokenBillingPreview({token,input,cache,output,margin,writeRate,rounding=0,tier}: Props) {
  const [sample,setSample] = useState({prompt: "1000",hit: "400",write: "0",completion: "200"});
  const [result,setResult] = useState<{key:string; text:string; quote?: {cost:number; gross:number}}>({key: "", text: ""});
  const [scenario, setScenario] = useState({ discount:"0", bonus:"0", fee:"0", rise:"0" });
  const estimate = result.quote && Object.values(scenario).every(v => v.trim()) ? saleScenario(result.quote.cost,
    result.quote.gross, +scenario.discount, +scenario.bonus, +scenario.fee, +scenario.rise) : null;
  const [busy,setBusy] = useState(false);
  const extra = tier ? Object.fromEntries(Object.keys(longContextFields).map(key => [key, String(tier[key] ?? "")])) : {};
  const query = new URLSearchParams({input,cache,output,margin,...extra,rounding: String(rounding),...(writeRate ? {writeRate} : {}),...sample}).toString();
  async function preview() {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/billing-preview?"+query,{headers: {Authorization: "Bearer "+token},cache: "no-store",signal: AbortSignal.timeout(10000)});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "当前无法试算");
      if (![data.cost, data.sale, data.credits, data.creditsPerYuan, data.difference].every(Number.isFinite)) throw new Error("试算结果不完整，请重新试算。");
      const notes = [
        data.contextTier === "long_context" ? "整次请求按长上下文档计费。" : data.contextTier === "standard" ? "整次请求按标准档计费。" : "",
        "按配置估算成本 ¥" + data.cost + "，售价 ¥" + data.sale + "。按 1 元兑换 " + data.creditsPerYuan + " 积分，预计扣 " + data.credits + " 积分。",
        "积分折算后与模型成本的差额为 ¥" + data.difference + "，未扣除赠送、折扣及手续费。",
        data.roundingUnit ? "各类用量按 " + data.roundingUnit + " Token 分档，非零至少一档，余量满六成进一档。" : "",
        data.cacheReadCapLoss > 0 ? "缓存读取按输入价封顶，这部分低于配置成本 ¥" + data.cacheReadCapLoss + "。" : "",
      ];
      setResult({key: query, text: notes.join(""), quote: {cost: data.cost, gross: data.credits / data.creditsPerYuan}});
    } catch(error) {
      setResult({key: query,text: error instanceof Error ? error.message : "当前无法试算"});
    } finally { setBusy(false); }
  }
  return <details className="rounded-lg border p-3 text-sm"><summary>按用量试算积分</summary>
    <div className="mt-3 flex flex-wrap items-end gap-3">
      {([["prompt","总输入 Token"],["hit","其中缓存读取"],["write","其中缓存写入"],["completion","输出 Token"]] as const).map(([field,label]) =>
        <label key={field} className="grid gap-1 text-xs">{label}<input type="number" min="0" step="1" value={sample[field]} onChange={event=>setSample({...sample,[field]:event.target.value})} className="w-28 rounded border p-2"/></label>)}
      <button type="button" className="rounded border px-3 py-2" disabled={busy || !token} onClick={()=>void preview()}>{busy ? "试算中…" : "试算"}</button>
    </div>
    {!writeRate && <p className="mt-2 text-xs">未单独设置缓存写入价，写入量按普通输入计费。</p>}
    {result.key === query && <p role="status" className="mt-2">{result.text}</p>}
    {result.key === query && result.quote && <fieldset className="mt-4 space-y-2 border-t pt-3" data-scenario="">
      <legend className="font-semibold">优惠与成本变化试算</legend>
      <div className="flex flex-wrap gap-3">
        {([["discount","充值优惠"],["bonus","额外赠分"],["fee","支付手续费"],["rise","成本上涨"]] as const).map(([key,label]) =>
          <label key={key} className="grid gap-1 text-xs">{label}（%）<input type="number" min="0" step="any"
            max={key === "fee" || key === "discount" ? 100 : 10000} className="w-28 rounded border p-2" value={scenario[key]}
            onChange={event=>setScenario({...scenario,[key]:event.target.value})} /></label>)}
      </div>
      <p aria-live="polite" className={estimate && estimate.gap < 0 ? "text-red-700" : ""}>{estimate
        ? "预计净收 ¥" + Number(estimate.receipts.toFixed(8)) + "，成本 ¥" + Number(estimate.expense.toFixed(8)) +
          (estimate.gap < 0 ? "，预计亏损 ¥" : "，预计剩余 ¥") + Number(Math.abs(estimate.gap).toFixed(8)) +
          "，占净收 " + (estimate.margin === null ? "—" : estimate.margin.toFixed(2) + "%")
        : "请填写非负百分比。优惠与手续费最多 100%，赠分和涨幅最多 10000%。"}</p>
      <p className="text-xs text-[var(--muted-foreground)]">按本次扣分折算，赠分按原积分计，手续费按优惠后实付计。仅作测算，不保存或改变实际扣费。</p>
    </fieldset>}
  </details>;
}

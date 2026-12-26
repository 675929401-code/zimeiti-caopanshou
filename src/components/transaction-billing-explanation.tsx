import {
  type PublicTransactionBillingExplanation,
} from "@/lib/public-billing-explanation";

interface Props {
  explanation?: PublicTransactionBillingExplanation;
  metadata?: Record<string, unknown> | null;
}

export function TransactionBillingExplanation({ explanation, metadata }: Props) {
  if (!explanation) return null;
  const prompt = metadata?.prompt_tokens;
  const cached = metadata?.cached_tokens;
  const written = metadata?.cache_write_tokens ?? 0;
  const ordinary = typeof prompt === "number" && typeof cached === "number" && typeof written === "number"
    && [prompt, cached, written].every(value => Number.isSafeInteger(value) && value >= 0)
    && cached + written <= prompt ? prompt - cached - written : undefined;
  const usage = [
    ["输入（含缓存）", prompt],
    ["普通输入", ordinary],
    ["缓存命中", cached],
    ["缓存写入", written || undefined],
    ["输出", metadata?.completion_tokens],
  ] as const;
  return (
    <div data-billing-explanation={explanation.status} className="mt-2 space-y-2 border-t border-[var(--border)] pt-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {typeof metadata?.agent_name === "string" && <span>智能体：{metadata.agent_name}</span>}
        {typeof metadata?.public_model_id === "string" && <span className="break-all">公开模型：{metadata.public_model_id}</span>}
        {usage.map(([label, value]) => typeof value === "number" && <span key={label}>{label} {value.toLocaleString("zh-CN")} Token</span>)}
      </div>
      {ordinary !== undefined && (Boolean(cached) || Boolean(written)) ? (
        <p>缓存用量已包含在输入总数中。{written ? "缓存写入未单独定价时按普通输入计费。" : ""}缓存命中部分不会再按普通输入计费。</p>
      ) : null}
      <p>{explanation.message}</p>
      <p data-wallet-link={explanation.walletLink.status}>{explanation.walletLink.message}</p>
    </div>
  );
}

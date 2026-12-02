import { MAX_CAMI_AMOUNT } from "@/lib/cami-amount";

export function CamiAmountFields({ kind, cash, credits, defaultCash, defaultCredits, onCash, onCredits }: {
  kind: "membership" | "recharge";
  cash: string;
  credits: string;
  defaultCash: number;
  defaultCredits: number;
  onCash: (value: string) => void;
  onCredits: (value: string) => void;
}) {
  const inputClass = "w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm tabular-nums text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]";
  const presetsClass = "rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs tabular-nums hover:border-[var(--primary)]";
  return (
    <fieldset className="grid grid-cols-2 gap-4">
      <legend className="mb-2 text-sm font-semibold text-[var(--foreground)]">每张卡到账</legend>
      <div>
        <label htmlFor="cami-cash" className="mb-1 block text-xs text-[var(--secondary-foreground)]">现金（元）</label>
        <input id="cami-cash" className={inputClass} type="number" min={0} max={MAX_CAMI_AMOUNT} step="0.01"
          value={cash} placeholder={defaultCash.toFixed(2)} onChange={event => onCash(event.target.value)} />
        {kind === "recharge" && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="常用现金金额">
          {[50, 100, 200, 500].map(amount => <button type="button" key={amount} className={presetsClass} onClick={() => onCash(String(amount))}>¥{amount}</button>)}
        </div>}
      </div>
      <div>
        <label htmlFor="cami-credits" className="mb-1 block text-xs text-[var(--secondary-foreground)]">积分</label>
        <input id="cami-credits" className={inputClass} type="number" min={0} max={MAX_CAMI_AMOUNT} step="0.000001"
          value={credits} placeholder={String(defaultCredits)} onChange={event => onCredits(event.target.value)} />
        {kind === "recharge" && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="常用积分">
          {[1000, 5000, 10000].map(amount => <button type="button" key={amount} className={presetsClass} onClick={() => onCredits(String(amount))}>{amount.toLocaleString("zh-CN")} 积分</button>)}
        </div>}
      </div>
    </fieldset>
  );
}

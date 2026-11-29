'use client';

type Row = Record<string, unknown>;

export const commerceJobStatus: Record<string, string> = {
  queued: '排队中', running: '执行中', processing: '供应商处理中', saving: '保存中',
  succeeded: '成功', failed: '失败', unknown: '结果待确认', save_failed: '结果待保存',
};
const eventNames: Record<string, string> = {
  ...commerceJobStatus, validated: '参数已校验', 'inputs-ready': '素材已就绪',
  'billing-committed': '扣费已确认', 'director-funds-checked': '编导费用已核对',
  'provider-dispatched': '已提交原任务', 'recovered-undispatched-billing': '恢复未下发任务',
};
const billingStatus: Record<string, string> = {
  awaiting_result: '待结果确认', not_charged: '未扣款', charge_pending: '扣款待确认', charged: '已扣款',
  exempt: '费用豁免', zero_price: '免费', refund_pending: '退款待确认', refunded: '已退款',
  revenue_pending: '入账待确认', revenue_recorded: '已入账', reconciliation_required: '待人工对账',
};

function commerceMoney(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? '¥' + value.toFixed(4) : '—';
}

export function commerceDateTime(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? new Date(number).toLocaleString('zh-CN') : '—';
}

export function CommerceJobTracePanel({ job, trace, failure, close, checkBilling, busy }: {
  job: Row; trace: Row | null; failure: string; close: () => void; checkBilling?: () => void; busy: boolean;
}) {
  const configuration = trace?.configuration as Row | undefined;
  const route = trace?.route as Row | undefined;
  const model = trace?.model as Row | undefined;
  const errorSummary = trace?.errorSummary as Row | undefined;
  const billing = job.billingAdmin as Row | undefined;
  const events = Array.isArray(trace?.events) ? trace.events as Row[] : [];
  return <section className="mt-4 rounded-xl border border-[var(--border)] p-4" aria-label="原任务详情">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 tabIndex={-1} className="font-medium">原任务详情</h4>
      <div className="flex flex-wrap gap-2">
        {checkBilling && <button type="button" disabled={busy || !trace} className="rounded border border-[var(--border)] px-2 py-1" onClick={checkBilling}>核对原单账务</button>}
        <button type="button" className="rounded border border-[var(--border)] px-2 py-1" onClick={close}>关闭详情</button>
      </div>
    </div>
    <p className="mt-2 break-all text-sm">任务 {String(job.id)}</p>
    {failure && <p role="alert" className="mt-2 text-sm text-red-600">{failure}</p>}
    {!trace && !failure && <p role="status" className="mt-2 text-sm">正在读取原任务…</p>}
    {trace && <>
      <dl className="mt-3 grid gap-2 text-sm md:grid-cols-3">
        <div><dt>功能</dt><dd>{String(route?.label || job.operationLabel || '—')}{trace.scene ? ' · ' + trace.scene : ''}</dd></div>
        <div><dt>模型</dt><dd>{String(model?.name || '—')}</dd></div>
        <div><dt>当前状态</dt><dd>{commerceJobStatus[String(trace.status)] || String(trace.status)}</dd></div>
        <div><dt>配置版本</dt><dd>{configuration?.releaseVersion ? 'v' + configuration.releaseVersion : '历史任务'} · 提示词 {String(trace.promptVersion ?? '—')} · 路由 {String(configuration?.routeVersion ?? '—')}</dd></div>
        <div><dt>首次异常</dt><dd>{commerceDateTime(job.firstExceptionAt)}</dd></div>
        <div><dt>最近更新</dt><dd>{commerceDateTime(job.updatedAt)}</dd></div>
        <div><dt>报价</dt><dd className="break-all">{String(configuration?.quoteId || '—')}</dd></div>
        <div><dt>结算状态</dt><dd>{billing?.status ? billingStatus[String(billing.status)] || String(billing.status) : '无结算记录'}</dd></div>
        <div><dt>最近核对</dt><dd>{commerceDateTime(job.lastBillingCheckedAt)}</dd></div>
        {billing && <>
          <div><dt>原单金额</dt><dd>{commerceMoney(billing.charged)}</dd></div>
          <div><dt>{billing.costSource === 'provider_actual' ? '实际成本' : '预计成本'}</dt><dd>{commerceMoney(billing.cost)}</dd></div>
          <div><dt>{billing.costSource === 'provider_actual' ? '实际利润' : '预计利润'}</dt><dd>{commerceMoney(billing.profit)}</dd></div>
          {Boolean(billing.parentQuoteId) && <div><dt>父报价</dt><dd className="break-all">{String(billing.parentQuoteId)}</dd></div>}
        </>}
        <div><dt>素材和产物</dt><dd>{Number(trace.inputCount || 0)} 个输入 · {Number(trace.outputCount || 0)} 个产物</dd></div>
      </dl>
      {Boolean(errorSummary?.message) && <p className="mt-3 break-words rounded bg-amber-500/10 px-2 py-1 text-sm">{String(errorSummary?.message)}</p>}
      <ol className="mt-3 max-h-52 space-y-1 overflow-auto border-l border-[var(--border)] pl-3 text-sm" aria-label="任务事件">
        {events.map((event, index) => <li key={String(event.at) + '-' + index}>{commerceDateTime(event.at)} · {eventNames[String(event.stage)] || String(event.stage)}</li>)}
      </ol>
      {Boolean(trace.hasProviderTask) && <p className="mt-2 text-sm">已关联供应商原任务</p>}
    </>}
  </section>;
}

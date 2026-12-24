'use client';

import { useEffect, useState } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { VoiceGeneration } from '@/lib/types';
import { voiceMoney } from '@/lib/vs/voice-wallet';

const USAGE_PAGE_SIZE = 100;
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

type Usage = {
  tasks: number;
  completed: number;
  seconds: number;
  cash: number;
};

export default function VoiceWorkspaceUsage({ token, refreshKey }: { token?: string | null; refreshKey: string }) {
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open || !token) return;
    const controller = new AbortController();
    setUsage(null);
    setError(false);
    void (async () => {
      try {
        const response = await fetch(`/api/voice/history?scope=workspace&page=1&pageSize=${USAGE_PAGE_SIZE}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        const payload = await response.json();
        if (!response.ok || !payload.success || !Array.isArray(payload.data?.items)) throw new Error('VOICE_USAGE_UNAVAILABLE');
        const settled = (payload.data.items as VoiceGeneration[]).filter(item => item.status === 'success');
        if (!controller.signal.aborted) setUsage({
          tasks: payload.data.items.length,
          completed: settled.length,
          seconds: settled.reduce((total, item) => total + (item.outputDuration ?? 0), 0),
          cash: settled.reduce((total, item) => item.voiceWallet === 'cash' ? total + (item.voicePayment ?? 0) : total, 0),
        });
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [open, token, refreshKey, retry]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="vs-workspace-usage-trigger"><ChartNoAxesColumn size={16} aria-hidden="true" />用量统计</PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-80 rounded-xl p-4" aria-label="工作台用量">
        <h2 className="text-sm font-semibold">工作台用量</h2>
        <p className="mt-1 text-xs text-muted-foreground">最近 {USAGE_PAGE_SIZE} 条任务 · 仅统计已完成订单</p>
        {!token ? <p className="mt-3 text-sm">登录后查看用量。</p>
          : error ? <div role="alert" className="mt-3 flex flex-wrap gap-2 text-sm">
            <span>用量暂时无法读取。</span>
            <button type="button" className="underline underline-offset-2" onClick={() => setRetry(value => value + 1)}>重试</button>
          </div> : !usage ? <p role="status" className="mt-3 text-sm">正在读取用量…</p>
            : <dl className="mt-3 grid grid-cols-3 gap-2 tabular-nums" data-voice-usage-ready>
              <div><dt className="text-xs text-muted-foreground">完成任务</dt><dd className="mt-1 text-lg font-semibold">{number.format(usage.completed)}<span className="text-xs font-normal text-muted-foreground"> / {number.format(usage.tasks)}</span></dd></div>
              <div><dt className="text-xs text-muted-foreground">成品时长</dt><dd className="mt-1 text-lg font-semibold">{number.format(usage.seconds)}<span className="ml-1 text-xs font-normal text-muted-foreground">秒</span></dd></div>
              <div><dt className="text-xs text-muted-foreground">现金实付</dt><dd className="mt-1 break-all text-base font-semibold">{voiceMoney(usage.cash)}</dd></div>
            </dl>}
      </PopoverContent>
    </Popover>
  );
}

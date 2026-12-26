'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RefreshCw, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import type { VoicePriceChange, VoicePriceSnapshot } from '@/lib/voice-studio/model-price-history';
import { VOICE_PRICING_SERVICES, voiceRateDefaults, hasVoiceServiceBillingUnit, voicePricingService, voicePricingSupport, voicePricingUnitMultiplier } from '@/lib/vs/model-config';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// ===== 类型定义 =====
interface DashboardData {
  totalUsers: number;
  totalVoices: number;
  todayJobs: number;
  activeApiKeys: number;
  providerConfig?: {
    configured: boolean;
    source: 'plugins' | 'environment' | 'none';
  };
  activeLicenses: number;
  todayRevenue: string;
}

interface ModelConfig {
  id: string;
  configurationId?: string;
  name: string;
  modelId: string;
  resourceId: string;
  totalPrice: number;
  totalChars: number;
  costPrice: number;
  unit: string;
  profitMargin: number;
  isActive: boolean;
  sort: number;
  updatedAt: number | string;
  runtimeSupported?: boolean;
  serviceDescription?: string;
}


const API = '/api/admin/voice-studio';

const pricingActionLabels: Record<VoicePriceChange['action'], string> = {
  create: '新增',
  update: '修改',
  deactivate: '停用',
  delete: '删除',
};

function VoicePriceSnapshotView({ snapshot }: { snapshot: VoicePriceSnapshot | null }) {
  if (!snapshot) return <span>无</span>;
  return (
    <div className="space-y-1">
      <p>{snapshot.name} · {snapshot.isActive ? '启用' : '停用'}</p>
      <p>套餐 ¥{snapshot.totalPrice} / {Number(snapshot.totalChars).toLocaleString('zh-CN')}{snapshot.unit === '千字符' ? '字符' : snapshot.unit}</p>
      <p>单位成本 ¥{Number(snapshot.costPrice).toFixed(4)} / {snapshot.unit} · 加价 {snapshot.profitMargin}%</p>
    </div>
  );
}

function VoicePriceHistoryDialog({ open, onOpenChange, adminFetch }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  adminFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}) {
  const [history, setHistory] = useState<VoicePriceChange[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ view: 'history' });
    if (before !== null) query.set('before', String(before));
    setError('');
    setBusy(true);
    async function loadHistory() {
      try {
        const response = await adminFetch(API + '/models?' + query.toString(), { signal: controller.signal });
        const body = await response.json();
        if (!response.ok || body.success !== true) throw new Error(body.message || '暂时无法读取语音计价历史');
        if (!controller.signal.aborted) {
          setHistory(body.data.entries);
          setNextBefore(body.data.nextBefore);
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '暂时无法读取语音计价历史');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void loadHistory();
    return () => controller.abort();
  }, [adminFetch, before, open, reload]);

  return (
    <Dialog open={open} onOpenChange={next => {
      if (!next) setBefore(null);
      onOpenChange(next);
    }}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>语音计价历史</DialogTitle>
          <DialogDescription>查看后台每次保存前后的计价和启用状态。功能启用前的改价记录以当时的原单为准。</DialogDescription>
        </DialogHeader>
        {busy && <p role="status" className="text-sm text-muted-foreground">正在读取计价历史…</p>}
        {!busy && error && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{error}</p><Button size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>重试</Button></div>}
        {!busy && !error && history.length === 0 && <p className="text-sm text-muted-foreground">暂无计价变更记录。</p>}
        {!busy && !error && history.length > 0 && (
          <Table>
            <TableHeader><TableRow><TableHead>时间与操作</TableHead><TableHead>修改前</TableHead><TableHead>修改后</TableHead></TableRow></TableHeader>
            <TableBody>{history.map(row => (
              <TableRow key={row.id}>
                <TableCell>
                  <p className="font-medium">{pricingActionLabels[row.action]} {row.modelId}</p>
                  <p className="text-xs text-muted-foreground">{new Date(row.changedAt).toLocaleString('zh-CN')}</p>
                  <p className="break-all text-xs text-muted-foreground">操作人 {row.actorId}</p>
                </TableCell>
                <TableCell><VoicePriceSnapshotView snapshot={row.before} /></TableCell>
                <TableCell><VoicePriceSnapshotView snapshot={row.after} /></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
        <DialogFooter>
          {before !== null && <Button size="sm" variant="outline" disabled={busy} onClick={() => setBefore(null)}>回到最新</Button>}
          {nextBefore !== null && <Button size="sm" variant="outline" disabled={busy} onClick={() => setBefore(nextBefore)}>更早记录</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== 主组件 =====
export function VoiceStudioAdminTab({ mode = 'catalog' }: { mode?: 'pricing' | 'catalog' }) {
  const pricing = mode === 'pricing';
  const [modelSearch, setModelSearch] = useState('');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [modelSaving, setModelSaving] = useState(false);
  const [priceHistoryOpen, setPriceHistoryOpen] = useState(false);
  const [focusConfigurationId, setFocusConfigurationId] = useState('');
  useEffect(() => {
    if (!pricing) return;
    const requested = new URLSearchParams(window.location.search).get('voiceModel');
    if (requested && /^cfg_[0-9a-f]{12}$/u.test(requested)) setFocusConfigurationId(requested);
  }, [pricing]);
  const focusedModel = models.find(model => model.configurationId === focusConfigurationId);

  const adminFetch = useCallback((input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  }, []);

  const adminMutation = async (url: string, init: RequestInit) => {
    const response = await adminFetch(url, init);
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.success !== true) throw new Error(data?.message || '操作失败，请稍后重试');
    return data;
  };

  // 音色管理
  const [voices, setVoices] = useState<any[]>([]);
  const [voicePage, setVoicePage] = useState(1);
  const [voiceTotal, setVoiceTotal] = useState(0);
  const [voiceLoadError, setVoiceLoadError] = useState('');
  const [voiceLoading, setVoiceLoading] = useState(true);
  const voiceRead = useRef<AbortController | null>(null);
  const [voiceSearch, setVoiceSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [syncResult, setSyncResult] = useState<any>(null);

  // 模型编辑弹窗
  const [modelDialogOpen, setModelDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelConfig | null>(null);
  const [modelForm, setModelForm] = useState({
    name: '', modelId: '', resourceId: '',
    totalPrice: '', totalChars: '', unit: '千字符', profitMargin: '0', isActive: false,
  });
  const availableServices = VOICE_PRICING_SERVICES.filter(service => !models.some(model => model.modelId === service.modelId));

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [dashRes, modelRes] = await Promise.all([
        adminFetch(`${API}/dashboard`, { cache: 'no-store' }),
        pricing ? adminFetch(`${API}/models`, { cache: 'no-store' }) : null,
      ]);
      if (!dashRes.ok || (modelRes && !modelRes.ok)) throw new Error('管理员会话无效或语音后台暂时不可用');
      const dashData = await dashRes.json();
      if (dashData.success) setDashboard(dashData.data);
      if (modelRes) {
        const modelData = await modelRes.json();
        if (!modelData.success || !Array.isArray(modelData.data)) throw new Error('语音模型读取失败');
        setModels(modelData.data);
      }
    } catch (e) {
      console.error('voice-studio admin fetch error:', e);
      setLoadError(e instanceof Error ? e.message : '语音后台加载失败');
    } finally {
      setLoading(false);
    }
  }, [adminFetch, pricing]);

  // 音色列表加载
  const fetchVoices = useCallback(async () => {
    voiceRead.current?.abort();
    const controller = new AbortController();
    voiceRead.current = controller;
    setVoiceLoadError(''); setVoiceLoading(true);
    try {
      const res = await adminFetch(`${API}/voices?page=${voicePage}&limit=20&search=${encodeURIComponent(voiceSearch)}`, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error('音色列表加载失败');
      const data = await res.json();
      if (data.success !== true || !Array.isArray(data.data?.voices)) throw new Error('音色列表读取失败');
      if (!controller.signal.aborted) { setVoices(data.data.voices); setVoiceTotal(data.data.total); }
    } catch {
      if (!controller.signal.aborted) setVoiceLoadError('音色列表暂时无法读取，可在本区刷新重试。');
    } finally {
      if (!controller.signal.aborted) setVoiceLoading(false);
    }
  }, [adminFetch, voicePage, voiceSearch]);

  // 搜索时重置到第一页
  const handleVoiceSearch = (val: string) => {
    setVoiceSearch(val);
    setVoicePage(1);
  };

  // 搜索防抖
  useEffect(() => {
    if (pricing) return;
    const timer = setTimeout(() => { fetchVoices(); }, 300);
    return () => { clearTimeout(timer); voiceRead.current?.abort(); };
  }, [fetchVoices, pricing]);

  const handleSyncVoices = async () => {
    setSyncing(true);
    try {
      setActionError('');
      const data = await adminMutation(`${API}/voices/sync`, { method: 'POST' });
      if (data.success) {
        setSyncResult(data.data);
        setSyncDialogOpen(true);
        fetchVoices();
        fetchAll();
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '同步失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleVoice = async (voiceId: string, field: string, value: boolean) => {
    setActionError('');
    try {
      await adminMutation(API + '/voices/' + encodeURIComponent(voiceId), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: value }),
      });
      await fetchVoices();
    } catch (error) { setActionError(error instanceof Error ? error.message : '音色更新失败'); }
  };

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // ===== 模型 CRUD =====
  const openAddModel = () => {
    setActionError('');
    setEditingModel(null);
    setModelForm({ name: '', modelId: '', resourceId: '', totalPrice: '', totalChars: '', unit: '千字符', profitMargin: '0', isActive: false });
    setModelDialogOpen(true);
  };

  const openEditModel = (m: ModelConfig) => {
    setActionError('');
    setEditingModel(m);
    const service = voicePricingService(m.modelId);
    const unitChanged = Boolean(service && !hasVoiceServiceBillingUnit(m.modelId, m.unit));
    setModelForm({
      name: m.name, modelId: m.modelId, resourceId: m.resourceId || '',
      totalPrice: unitChanged ? '' : String(m.totalPrice), totalChars: unitChanged ? '' : String(m.totalChars),
      unit: service?.unit || m.unit || '千字符', profitMargin: String(m.profitMargin), isActive: !!m.isActive,
    });
    setModelDialogOpen(true);
  };

  const saveModel = async () => {
    if (modelSaving) return;
    setModelSaving(true); setActionError('');
    const body = { ...modelForm, totalPrice: Number(modelForm.totalPrice), totalChars: Number(modelForm.totalChars), profitMargin: Number(modelForm.profitMargin) };
    try {
      await adminMutation(API + '/models', { method: editingModel ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(editingModel ? { id: editingModel.id, expectedUpdatedAt: editingModel.updatedAt, ...body } : body) });
      setModelDialogOpen(false); await fetchAll();
    } catch (error) { setActionError(error instanceof Error ? error.message : '模型保存失败'); }
    finally { setModelSaving(false); }
  };
  const deleteModel = async (model: ModelConfig) => {
    if (!confirm('确认删除此模型配置？历史计价记录会保留。')) return;
    const query = new URLSearchParams({ id: model.id, expectedUpdatedAt: String(model.updatedAt) });
    setActionError('');
    try { await adminMutation(API + '/models?' + query.toString(), { method: 'DELETE' }); await fetchAll(); }
    catch (error) { setActionError(error instanceof Error ? error.message : '删除失败'); }
  };
  const toggleModelActive = async (m: ModelConfig) => {
    setActionError('');
    try { await adminMutation(API + '/models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.id, expectedUpdatedAt: m.updatedAt, isActive: !m.isActive }) }); await fetchAll(); }
    catch (error) { setActionError(error instanceof Error ? error.message : '模型更新失败'); }
  };

  const term = modelSearch.trim().toLowerCase();
  const listed = models.filter(model => [model.name, model.modelId, model.resourceId, model.unit]
    .some(value => value?.toLowerCase().includes(term)));
  // ===== 渲染 =====
  if (loading) {
    return <div className="flex items-center justify-center py-20 text-muted-foreground">加载中...</div>;
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-center" role="alert">
        <p className="text-sm font-semibold text-destructive">{loadError}</p>
        <Button type="button" variant="outline" onClick={() => void fetchAll()}>重新加载</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {pricing && focusConfigurationId && <section aria-label="巡检对应的语音计价" className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 text-sm">
        <h4 className="font-semibold">巡检对应的语音计价</h4>
        <p className="mt-1 break-all font-mono text-xs text-[var(--muted-foreground)]">{focusConfigurationId}</p>
        {focusedModel ? <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="break-words">{focusedModel.name} · {focusedModel.modelId}</p>
          <Button size="sm" variant="outline" onClick={() => openEditModel(focusedModel)}>编辑此计价配置</Button>
        </div> : <p className="mt-2">没有找到对应的语音计价配置，请刷新巡检列表。</p>}
      </section>}
      {actionError && !modelDialogOpen && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      {/* ===== 1. 仪表盘统计 ===== */}
      {!pricing && <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="本站用户数" value={dashboard?.totalUsers ?? 0} color="bg-blue-500/10 text-blue-400" />
        <StatCard label="总音色数" value={dashboard?.totalVoices ?? 0} color="bg-emerald-500/10 text-emerald-400" />
        <StatCard label="今日完成合成" value={dashboard?.todayJobs ?? 0} color="bg-amber-500/10 text-amber-400" />
        <StatCard label="供应商配置" value={dashboard?.activeApiKeys ?? 0} color="bg-purple-500/10 text-purple-400" />
      </div>}

      {pricing && <>
      <section aria-label="语音模型" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-base font-semibold">语音模型</h4>
            <p className="text-xs text-muted-foreground mt-1">按实际计费字符或原始音频时长结算。利润加价率为 0% 时，销售价等于成本价。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-8 w-48 text-sm" type="search" aria-label="搜索语音模型" placeholder="搜索语音模型或 ID" value={modelSearch} onChange={e => setModelSearch(e.target.value)} />
            <Button size="sm" variant="outline" onClick={() => setPriceHistoryOpen(true)}>计价历史</Button>
            <Button size="sm" variant="outline" onClick={fetchAll}>刷新</Button>
            <Button size="sm" onClick={openAddModel}>添加语音模型</Button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
        <table className="w-full min-w-[890px] text-left text-sm tabular-nums">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>{['模型 / 服务', '状态', '上游价格', '成本价', '利润加价率', '销售价', '操作'].map(label =>
              <th key={label} className="whitespace-nowrap px-3 py-3 font-medium">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
          {listed.length === 0 ? (
            <tr><td colSpan={7} className="text-sm text-muted-foreground py-8 text-center">{term ? '没有匹配的语音模型' : '暂无语音模型'}</td></tr>
          ) : listed.map(m => {
            const service = voicePricingService(m.modelId);
            const unitCompatible = hasVoiceServiceBillingUnit(m.modelId, m.unit);
            const activePricing = m.isActive && unitCompatible;
            const billingStatus = !service ? (voicePricingSupport(m.modelId).status === 'retired' ? '历史服务已退役' : '服务未接入')
              : !unitCompatible ? '计费单位待修正' : m.isActive ? '计价已启用' : '计价已停用';
            const costPrice = m.costPrice;
            const sellPrice = costPrice * (1 + m.profitMargin / 100);
            const quantity = Number(m.totalChars).toLocaleString('zh-CN');
            const twStr = `¥${m.totalPrice}/${quantity}${m.unit === '千字符' ? '字符' : m.unit}`;
            return (
              <tr key={m.id} className="hover:bg-muted/25">
                <td className="px-3 py-3" title={m.serviceDescription || voicePricingSupport(m.modelId).description}>
                  <b className="block font-semibold">{m.name}</b>
                  <span className="font-mono text-xs text-muted-foreground">{m.modelId}</span>
                </td>
                <td className="px-3 py-3"><Badge variant={activePricing ? 'default' : 'secondary'} className="whitespace-nowrap text-[11px]">{billingStatus}</Badge></td>
                <td className="px-3 py-3 whitespace-nowrap text-xs">{twStr}</td>
                <td className="px-3 py-3 whitespace-nowrap text-xs">¥{costPrice.toFixed(4)}/{m.unit}</td>
                <td className="px-3 py-3">{m.profitMargin}%</td>
                <td className="px-3 py-3 whitespace-nowrap">
                  <b className="font-semibold">¥{sellPrice.toFixed(4)}/{m.unit}</b>
                  {m.unit === '分钟' && <span className="block text-xs text-muted-foreground">约 ¥{(sellPrice/60).toFixed(6)}/秒</span>}
                </td>
                <td className="px-2 py-3">
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" className="text-xs h-7 px-2" onClick={() => openEditModel(m)}>编辑</Button>
                    <Button size="sm" variant="ghost" className="text-xs h-7 px-2" onClick={() => toggleModelActive(m)} disabled={!m.isActive && !unitCompatible}>
                      {m.isActive ? '禁用' : '启用'}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-xs h-7 px-2 text-destructive hover:text-destructive" onClick={() => deleteModel(m)}>删除</Button>
                  </div>
                </td>
              </tr>
            );
          })}
          </tbody>
        </table>
        </div>
      </section>
      <VoicePriceHistoryDialog open={priceHistoryOpen} onOpenChange={setPriceHistoryOpen} adminFetch={adminFetch} />
      </>}

      {/* ===== 音色管理 ===== */}
      {!pricing && <>
      <a href="/admin?tab=models&modelType=voice" className="inline-flex text-sm font-medium hover:underline">前往模型资源池管理语音模型 ↗</a>
      <Card id="workspace-voice-catalog">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">会员音色目录</CardTitle>
            {voiceLoadError && <p role="alert" className="text-sm text-destructive">{voiceLoadError}</p>}
            <p className="text-xs text-muted-foreground mt-1">共 {voiceTotal} 个音色</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="搜索音色名称或ID..."
                value={voiceSearch}
                onChange={(e) => handleVoiceSearch(e.target.value)}
                className="h-8 w-[200px] pl-8 text-sm"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => void fetchVoices()} disabled={voiceLoading}>
              <RefreshCw className="h-3 w-3 mr-1" /> 刷新
            </Button>
            <Button variant="outline" size="sm" onClick={handleSyncVoices} disabled={syncing}>
              <RefreshCw className={`h-3 w-3 mr-1 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? '同步中...' : '同步已核对中文音色'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[180px]">名称</TableHead>
                <TableHead className="w-[200px]">Speaker ID</TableHead>
                <TableHead>分类</TableHead>
                <TableHead className="w-[60px]">性别</TableHead>
                <TableHead className="w-[60px]">推荐</TableHead>
                <TableHead className="w-[60px]">启用</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {voices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    {voiceSearch ? '未找到匹配的音色' : '暂无音色数据'}
                  </TableCell>
                </TableRow>
              ) : voices.map((v: any) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium text-sm">{v.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground font-mono">{v.speakerId}</TableCell>
                  <TableCell><Badge variant="secondary" className="text-xs">{v.category || '—'}</Badge></TableCell>
                  <TableCell className="text-xs">{v.gender === 'female' ? '女' : v.gender === 'male' ? '男' : '—'}</TableCell>
                  <TableCell>
                    <Switch
                      checked={!!v.isRecommended}
                      onCheckedChange={() => handleToggleVoice(v.id, 'isRecommended', !v.isRecommended)}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={!!v.isActive}
                      onCheckedChange={() => handleToggleVoice(v.id, 'isActive', !v.isActive)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {/* 分页 */}
          {voiceTotal > 0 && (
            <div className="flex items-center justify-between mt-4">
              <p className="text-xs text-muted-foreground">
                第 {(voicePage - 1) * 20 + 1}-{Math.min(voicePage * 20, voiceTotal)} 条，共 {voiceTotal} 条
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={voicePage <= 1}
                  onClick={() => setVoicePage(p => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                {Array.from({ length: Math.ceil(voiceTotal / 20) }, (_, i) => i + 1)
                  .filter(p => {
                    const total = Math.ceil(voiceTotal / 20);
                    if (total <= 7) return true;
                    if (p === 1 || p === total) return true;
                    if (Math.abs(p - voicePage) <= 1) return true;
                    return false;
                  })
                  .map((p, idx, arr) => {
                    const prev = arr[idx - 1];
                    const showEllipsis = prev && p - prev > 1;
                    return (
                      <span key={p} className="flex items-center">
                        {showEllipsis && <span className="px-1 text-muted-foreground text-xs">...</span>}
                        <Button
                          variant={p === voicePage ? 'default' : 'outline'}
                          size="sm"
                          className="h-8 w-8 p-0"
                          onClick={() => setVoicePage(p)}
                        >
                          {p}
                        </Button>
                      </span>
                    );
                  })}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={voicePage >= Math.ceil(voiceTotal / 20)}
                  onClick={() => setVoicePage(p => Math.min(Math.ceil(voiceTotal / 20), p + 1))}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </>}

      {/* ===== 模型编辑弹窗 ===== */}
      {pricing && <Dialog open={modelDialogOpen} onOpenChange={setModelDialogOpen}>
        <DialogContent className="sm:max-w-[560px] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingModel ? '编辑语音模型' : '添加语音模型'}</DialogTitle>
            <DialogDescription>{!editingModel && availableServices.length === 0
              ? '已接入的语音模型均已添加。选择已有模型可编辑价格，不会重复创建。'
              : '按上游计费单位填写成本，利润加价率默认 0%。保存后对新订单生效。'}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>显示名称</Label>
                <Input placeholder="如: 语音合成 2.0" value={modelForm.name} onChange={e => setModelForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="voice-pricing-service">计价服务</Label>
                <Select value={modelForm.modelId} onValueChange={value => {
                  const existing = models.find(model => model.modelId === value);
                  if (existing) { openEditModel(existing); return; }
                  const service = voicePricingService(value);
                  if (service) setModelForm(form => ({ ...form, ...voiceRateDefaults(value), modelId: value, name: service.name, resourceId: service.resourceId, unit: service.unit }));
                }} disabled={!!editingModel}>
                  <SelectTrigger id="voice-pricing-service"><SelectValue placeholder="选择已接入服务" /></SelectTrigger>
                  <SelectContent>
                    {editingModel && !voicePricingService(editingModel.modelId) && <SelectItem value={editingModel.modelId}>历史未接入项：{editingModel.modelId}</SelectItem>}
                    {VOICE_PRICING_SERVICES.map(service => <SelectItem key={service.modelId} value={service.modelId}>{service.name}{!editingModel && models.some(model => model.modelId === service.modelId) ? ' · 已添加，编辑' : ''}</SelectItem>)}
                  </SelectContent>
                </Select>
                {modelForm.modelId && <p className="text-[11px] text-muted-foreground">计价标识：{modelForm.modelId}</p>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>资源标识</Label>
                <Input placeholder="所选服务的资源标识" value={modelForm.resourceId} onChange={e => setModelForm(f => ({ ...f, resourceId: e.target.value }))} />
                <p className="text-[11px] text-muted-foreground">仅作计价说明。供应商密钥由主站统一配置中心管理。</p>
              </div>
              <div className="space-y-2">
                <Label>计费单位</Label>
                <Select value={modelForm.unit} onValueChange={v => setModelForm(f => ({ ...f, unit: v }))} disabled={Boolean(voicePricingService(modelForm.modelId))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="千字符">千字符</SelectItem>
                    <SelectItem value="分钟">分钟</SelectItem>
                    <SelectItem value="次">次</SelectItem>
                  </SelectContent>
                </Select>
                {editingModel && voicePricingService(editingModel.modelId) && !hasVoiceServiceBillingUnit(editingModel.modelId, editingModel.unit)
                  && <p className="text-xs text-muted-foreground">历史单位为{editingModel.unit}，请按当前单位重新填写已确认的套餐成本和数量。</p>}
              </div>
            </div>
            <div className="rounded-lg border border-border/50 bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              {dashboard?.providerConfig?.configured
                ? `已配置供应商密钥（${dashboard.providerConfig.source === 'plugins' ? '主站配置中心' : '服务器环境'}）`
                : '请在主站统一配置中心配置供应商密钥。'}
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor='voice-plan-cost'>上游成本（元）</Label>
                <Input id='voice-plan-cost' type="number" step="any" min="0" value={modelForm.totalPrice} onChange={e => setModelForm(f => ({ ...f, totalPrice: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor='voice-plan-quantity'>{modelForm.unit === '千字符' ? '计费字符数' : '计费数量（' + modelForm.unit + '）'}</Label>
                <Input id='voice-plan-quantity' type="number" value={modelForm.totalChars} onChange={e => setModelForm(f => ({ ...f, totalChars: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor='voice-plan-margin'>利润加价率 (%)</Label>
                <Input id='voice-plan-margin' type="number" min="0" max="10000" step="any" value={modelForm.profitMargin} onChange={e => setModelForm(f => ({ ...f, profitMargin: e.target.value }))} />
              </div>
            </div>
            {/* 预览计算 */}
            {(() => {
              const tw = Number(modelForm.totalPrice) || 0;
              const tc = Number(modelForm.totalChars) || 1;
              if (!modelForm.totalPrice.trim() || !modelForm.totalChars.trim() || tw <= 0 || tc <= 0) return <p className="text-xs text-muted-foreground">填写供应商计费金额和数量后可预览成本价与销售价。</p>;
              const cp = tw / tc * voicePricingUnitMultiplier(modelForm.unit);
              const sp = cp * (1 + (Number(modelForm.profitMargin) || 0) / 100);
              return (
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground space-y-1">
                  {Number(modelForm.profitMargin) === 0 && <p className="font-medium text-foreground">按成本价销售</p>}
                  <p>成本价 = {tw} ÷ {tc} × {voicePricingUnitMultiplier(modelForm.unit)} = <b className="text-foreground">¥{cp.toFixed(4)}/{modelForm.unit}</b></p>
                  <p>销售价 = {cp.toFixed(4)} × (1 + {modelForm.profitMargin}%) = <b className="text-emerald-600">¥{sp.toFixed(4)}/{modelForm.unit}</b></p>
                  <p>单位利润 ¥{(sp - cp).toFixed(4)}/{modelForm.unit}{modelForm.unit === '分钟' && <> · 售价约 ¥{(sp / 60).toFixed(6)}/秒</>}</p>
                </div>
              );
            })()}
            <div className="flex items-center gap-2">
              <Switch checked={modelForm.isActive} onCheckedChange={v => setModelForm(f => ({ ...f, isActive: v }))} disabled={!voicePricingService(modelForm.modelId) && !modelForm.isActive} />
              <Label>启用此计价服务</Label>
            </div>
          </div>
          {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setModelDialogOpen(false)}>取消</Button>
            <Button onClick={saveModel} disabled={modelSaving || !modelForm.name || !modelForm.modelId || !modelForm.totalPrice.trim() || !modelForm.totalChars.trim()}>{modelSaving ? '保存中…' : '保存'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}

      {/* 同步结果 Dialog */}
      <Dialog open={syncDialogOpen} onOpenChange={setSyncDialogOpen}>
        <DialogContent className="max-w-2xl bg-[var(--card)] border-[var(--border)] text-[var(--card-foreground)]">
          <DialogHeader>
            <DialogTitle className="text-foreground">同步结果</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              火山引擎官方音色 · 接近真人 · 中文/中英混合
            </DialogDescription>
          </DialogHeader>
          {syncResult && (
            <div className="space-y-4">
              {/* 总览卡片 */}
              <div className="grid grid-cols-4 gap-3">
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-center">
                  <div className="text-2xl font-bold text-foreground">{syncResult.matched ?? 0}</div>
                  <div className="text-xs text-muted-foreground mt-1">匹配</div>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-center">
                  <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{syncResult.added ?? 0}</div>
                  <div className="text-xs text-muted-foreground mt-1">新增</div>
                </div>
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-center">
                  <div className="text-2xl font-bold text-sky-600 dark:text-sky-400">{syncResult.updated ?? 0}</div>
                  <div className="text-xs text-muted-foreground mt-1">更新</div>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-center">
                  <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{syncResult.skipped ?? 0}</div>
                  <div className="text-xs text-muted-foreground mt-1">跳过</div>
                </div>
              </div>

              {/* 跳过原因分布 */}
              {syncResult.skippedDetails && (
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <div className="text-xs font-semibold text-muted-foreground mb-2">跳过原因分布</div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="flex items-center justify-between px-2 py-1 rounded bg-background">
                      <span className="text-muted-foreground">非中文</span>
                      <span className="font-semibold text-foreground">{syncResult.skippedDetails.nonChinese ?? 0}</span>
                    </div>
                    <div className="flex items-center justify-between px-2 py-1 rounded bg-background">
                      <span className="text-muted-foreground">非接近真人</span>
                      <span className="font-semibold text-foreground">{syncResult.skippedDetails.nonRealistic ?? 0}</span>
                    </div>
                    <div className="flex items-center justify-between px-2 py-1 rounded bg-background">
                      <span className="text-muted-foreground">其他</span>
                      <span className="font-semibold text-foreground">{syncResult.skippedDetails.other ?? 0}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 新增音色列表 */}
              {syncResult.addedVoices && syncResult.addedVoices.length > 0 && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-2">
                    ✅ 新增 {syncResult.addedVoices.length} 个中文音色
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {syncResult.addedVoices.map((v: any) => (
                      <div key={v.speakerId} className="flex items-center justify-between text-xs px-2 py-1.5 rounded bg-background">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">{v.name}</span>
                          <span className="text-muted-foreground">· {v.speakerId}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{v.gender}</span>
                          <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{v.scene}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 更新音色列表 */}
              {syncResult.updatedVoices && syncResult.updatedVoices.length > 0 && (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
                  <div className="text-xs font-semibold text-sky-700 dark:text-sky-300 mb-2">
                    🔄 更新 {syncResult.updatedVoices.length} 个音色
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {syncResult.updatedVoices.map((v: any) => (
                      <div key={v.speakerId} className="flex items-center justify-between text-xs px-2 py-1 rounded bg-background">
                        <span className="font-semibold text-foreground">{v.name}</span>
                        <span className="text-muted-foreground">{v.speakerId}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 官方音色总数提示 */}
              <div className="text-xs text-muted-foreground text-center pt-2 border-t border-border">
                已核对目录音色总数：{syncResult.official ?? 0} 个 · 本次匹配：{syncResult.matched ?? 0} 个
              </div>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setSyncDialogOpen(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ===== 子组件 =====
function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className={`rounded-lg border border-border/40 px-4 py-3 ${color}`}>
      <p className="text-xs opacity-70 mb-1">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}


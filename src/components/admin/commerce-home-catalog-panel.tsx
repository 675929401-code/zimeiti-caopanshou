'use client';
import { useCallback, useEffect, useState } from 'react';

type Row = Record<string, unknown>;
type EntryRow = {
  entryKind: 'scenario' | 'image_skill' | 'quick_tool';
  entryKey: string;
  draftPayload: Row | null;
  publishedPayload: Row | null;
  publishedVersion: number;
  status: 'active' | 'disabled';
  changeNote: string;
  updatedAt: string;
  publishedAt: string | null;
};
type OverviewItem = { key: string; baseline: Row; entry: EntryRow | null };
type OverviewGroup = { kind: EntryRow['entryKind']; items: OverviewItem[] };
type Overview = { groups: OverviewGroup[]; unknownEntries: EntryRow[]; historyAvailable: boolean };
type PublishedVersion = {
  version: number;
  payload: Row | null;
  action: 'legacy' | 'publish' | 'restore' | 'reset';
  sourceVersion: number | null;
  changeNote: string;
  publishedAt: string;
};
type PublicationPage = { versions: PublishedVersion[]; nextBeforeVersion: number | null };

type DraftForm = {
  name: string; description: string; image: string; prompt: string;
  stages: string; category: string; sortOrder: string; hidden: boolean; changeNote: string;
};

const box = 'rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5';
const input = 'w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]';
const button = 'rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--accent)] disabled:opacity-50';
const primary = 'rounded-xl bg-[var(--primary)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50';

const GROUP_LABEL: Record<EntryRow['entryKind'], string> = {
  scenario: '首页场景卡',
  image_skill: 'AI 图片技能卡',
  quick_tool: '快捷工具',
};
const KIND_FIELDS: Record<EntryRow['entryKind'], readonly string[]> = {
  scenario: ['name', 'description', 'image', 'prompt', 'stages', 'sortOrder', 'hidden'],
  image_skill: ['name', 'description', 'category', 'sortOrder', 'hidden'],
  quick_tool: ['name', 'sortOrder', 'hidden'],
};

function emptyForm(kind: EntryRow['entryKind'], baseline: Row, entry: EntryRow | null): DraftForm {
  const source = entry?.draftPayload || entry?.publishedPayload || {};
  const stages = Array.isArray(source.stages) ? source.stages.map(String) : Array.isArray(baseline.stages) ? (baseline.stages as unknown[]).map(String) : [];
  return {
    name: String(source.name ?? baseline.name ?? ''),
    description: String(source.description ?? baseline.description ?? ''),
    image: String(source.image ?? ''),
    prompt: String(source.prompt ?? (kind === 'scenario' ? baseline.prompt ?? '' : '')),
    stages: stages.join('\n'),
    category: String(source.category ?? baseline.category ?? ''),
    sortOrder: source.sortOrder !== undefined ? String(source.sortOrder) : '',
    hidden: source.hidden === true,
    changeNote: '',
  };
}

function payloadOf(kind: EntryRow['entryKind'], form: DraftForm): Row {
  const payload: Row = {};
  const fields = KIND_FIELDS[kind];
  if (fields.includes('name')) payload.name = form.name;
  if (fields.includes('description')) payload.description = form.description;
  if (fields.includes('image') && form.image.trim()) payload.image = form.image.trim();
  if (fields.includes('prompt')) payload.prompt = form.prompt;
  if (fields.includes('stages')) payload.stages = form.stages.split('\n').map((line) => line.trim()).filter(Boolean);
  if (fields.includes('category')) payload.category = form.category;
  if (fields.includes('sortOrder') && form.sortOrder.trim() !== '') payload.sortOrder = Number(form.sortOrder);
  if (fields.includes('hidden') && form.hidden) payload.hidden = true;
  return payload;
}

function entryStatus(item: OverviewItem): { label: string; tone: string } {
  const entry = item.entry;
  if (!entry) return { label: '基线展示', tone: 'text-[var(--muted-foreground)]' };
  if (entry.status === 'disabled') return { label: '已暂停覆盖', tone: 'text-amber-600' };
  if (entry.draftPayload) return { label: entry.publishedPayload ? `已发布 v${entry.publishedVersion} · 有新草稿` : '草稿待发布', tone: 'text-amber-600' };
  if (entry.publishedPayload) return { label: `已发布 v${entry.publishedVersion}${entry.publishedPayload.hidden === true ? ' · 会员入口已隐藏' : ''}`, tone: 'text-emerald-600' };
  if (entry.publishedVersion > 0) return { label: `默认展示 · v${entry.publishedVersion}`, tone: 'text-[var(--muted-foreground)]' };
  return { label: '基线展示', tone: 'text-[var(--muted-foreground)]' };
}

const PUBLICATION_LABEL = { legacy: '迁移保留', publish: '发布草稿', restore: '恢复历史', reset: '恢复默认' };
const FIELD_LABEL: Record<string, string> = {
  name: '名称', description: '简介', image: '图片', prompt: '提示语', stages: '创作步骤',
  category: '分类', sortOrder: '排序', hidden: '对会员隐藏',
};

function PublicationHistory({ token, entry, canManage, busy, restore }: {
  token: string; entry: EntryRow; canManage: boolean; busy: boolean; restore: (version: number) => void;
}) {
  const [beforeVersion, setBeforeVersion] = useState<number | null>(null);
  const [page, setPage] = useState<PublicationPage | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view: 'history', kind: entry.entryKind, key: entry.entryKey });
    if (beforeVersion !== null) query.set('beforeVersion', String(beforeVersion));
    async function read() {
      try {
        const response = await fetch(`/api/admin/commerce/home-catalog?${query}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || '读取发布历史失败');
        if (!controller.signal.aborted) setPage(result.history as PublicationPage);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      }
    }
    void read();
    return () => controller.abort();
  }, [token, entry.entryKind, entry.entryKey, beforeVersion]);

  function goTo(cursor: number | null) {
    setPage(null);
    setError('');
    setBeforeVersion(cursor);
  }

  return <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3 text-sm">
    <h5 className="font-semibold">发布历史</h5>
    {error && <p role="alert">{error}。可收起后重新读取。</p>}
    {!page && !error && <p role="status">正在读取发布历史…</p>}
    {page?.versions.length === 0 && <p>此条目还没有发布记录。</p>}
    {page?.versions.map(version => <div className="rounded-lg border border-[var(--border)] p-2" key={version.version}>
      <div className="flex flex-wrap items-center gap-2">
        <strong>v{version.version}</strong>
        <span>{PUBLICATION_LABEL[version.action]}{version.sourceVersion !== null ? ` · 来源 v${version.sourceVersion}` : ''}</span>
        {version.version === entry.publishedVersion && <span>{entry.status === 'active' ? '当前版本' : '当前版本 · 已暂停覆盖'}</span>}
        <time className="text-xs text-[var(--muted-foreground)]" dateTime={version.publishedAt}>{new Date(version.publishedAt).toLocaleString('zh-CN')}</time>
        {canManage && version.version < entry.publishedVersion && <button className={button} disabled={busy} onClick={() => restore(version.version)}>恢复 v{version.version}</button>}
      </div>
      {version.changeNote && <p className="mt-1 break-words text-[var(--muted-foreground)]">{version.changeNote}</p>}
      {version.payload ? <details className="mt-1">
        <summary className="cursor-pointer">查看版本内容</summary>
        <dl className="mt-1 space-y-1">
          {Object.entries(version.payload).map(([field, value]) => <div key={field} className="flex flex-wrap gap-x-2">
            <dt className="font-medium">{FIELD_LABEL[field] ?? field}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words">{Array.isArray(value) ? value.join('\n') : typeof value === 'boolean' ? (value ? '是' : '否') : String(value)}</dd>
          </div>)}
        </dl>
      </details> : <p className="mt-1 text-[var(--muted-foreground)]">使用默认展示</p>}
    </div>)}
    {page && <div className="flex gap-2">
      {beforeVersion !== null && <button className={button} onClick={() => goTo(null)}>回到最新版本</button>}
      {page.nextBeforeVersion !== null && <button className={button} onClick={() => goTo(page.nextBeforeVersion)}>更早的版本</button>}
    </div>}
  </div>;
}

export function CommerceHomeCatalogPanel({ token, canManage }: { token: string; canManage: boolean }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ kind: EntryRow['entryKind']; key: string; form: DraftForm; updatedAt: string | null } | null>(null);
  const [historyKey, setHistoryKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch('/api/admin/commerce/home-catalog', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) throw Error(body.error || '读取失败');
    setOverview(body.overview as Overview);
  }, [token]);
  useEffect(() => { void load().catch((error) => setNotice((error as Error).message)); }, [load]);

  async function mutate(body: Row, success: string) {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch('/api/admin/commerce/home-catalog', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '操作失败');
      if (body.action === 'saveDraft') setEditing(null);
      const version = ['publish', 'restore', 'reset'].includes(String(body.action)) ? data.entry?.publishedVersion : null;
      const confirmation = version ? `${success} 当前版本 v${version}。` : success;
      await load().then(
        () => setNotice(confirmation),
        () => setNotice(`${confirmation} 配置读回失败，请重新读取。`),
      );
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!overview) return <section className={box}>
    {notice ? <><p role="alert" className="text-sm">{notice}</p><button className={button} onClick={() => {
      setNotice('');
      void load().catch(error => setNotice((error as Error).message));
    }}>重新读取</button></> : <p role="status" className="text-sm text-[var(--muted-foreground)]">正在读取首页配置…</p>}
  </section>;

  return (
    <div className="grid gap-4">
      <section className={box}>
        <h3 className="font-semibold">首页配置</h3>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">保存草稿后再发布。会员端刷新时读取已发布版本，最多可能有约 15 秒缓存延迟。</p>
        {!overview.historyAvailable && <p role="status" className="mt-2 text-sm text-amber-600">首页发布服务尚未就绪。可以保存草稿，发布、恢复历史和恢复默认暂不可用。</p>}
        {notice && <p role="status" className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-600">{notice}</p>}
        <button className={`${button} mt-2`} disabled={busy} onClick={() => {
          setNotice('');
          void load().catch(error => setNotice((error as Error).message));
        }}>重新读取</button>
      </section>
      {overview.groups.map((group) => (
        <section key={group.kind} className={box}>
          <h4 className="font-semibold">{GROUP_LABEL[group.kind]} <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">{group.items.length} 项</span></h4>
          <div className="mt-3 space-y-2">
            {group.items.map((item) => {
              const status = entryStatus(item);
              const open = editing?.kind === group.kind && editing.key === item.key;
              const entry = item.entry;
              const identity = { kind: group.kind, key: item.key };
              const activeName = String((entry?.status === 'active' && entry.publishedPayload?.name) || item.baseline.name || item.key);
              const historyId = `${group.kind}:${item.key}`;
              const historyOpen = historyKey === historyId;
              const revision = entry && { ...identity, expectedVersion: entry.publishedVersion, expectedUpdatedAt: entry.updatedAt };
              return (
                <div key={item.key} className="rounded-xl border border-[var(--border)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">{activeName}</strong>
                    <code className="text-xs text-[var(--muted-foreground)]">{item.key}</code>
                    <span className={`text-xs ${status.tone}`}>{status.label}</span>
                    <span style={{ flex: 1 }} />
                    {canManage && <button className={button} disabled={busy} onClick={() => setEditing(open ? null : { ...identity, updatedAt: entry?.updatedAt ?? null, form: emptyForm(group.kind, item.baseline, entry) })}>{open ? '收起' : '编辑'}</button>}
                    {canManage && entry?.draftPayload && <button className={primary} disabled={busy || !overview.historyAvailable} onClick={() => void mutate({ ...revision, action: 'publish', expectedDraft: entry.draftPayload }, `「${activeName}」草稿已发布。`)}>发布</button>}
                    {canManage && entry?.publishedPayload && (entry.status === 'active'
                      ? <button className={button} disabled={busy} onClick={() => void mutate({ ...revision, action: 'setStatus', status: 'disabled' }, `「${item.key}」已暂停覆盖，会员端显示默认内容。`)}>暂停覆盖</button>
                      : <button className={button} disabled={busy} onClick={() => void mutate({ ...revision, action: 'setStatus', status: 'active' }, `「${item.key}」已恢复已发布配置。`)}>恢复覆盖</button>)}
                    {canManage && entry?.publishedPayload && <button className={button} disabled={busy || !overview.historyAvailable} onClick={() => {
                      if (window.confirm(`将「${activeName}」恢复默认展示并创建新版本？现有草稿和历史会保留。`)) {
                        void mutate({ ...revision, action: 'reset' }, `「${activeName}」已恢复默认展示。`);
                      }
                    }}>恢复默认</button>}
                    {overview.historyAvailable && !!entry?.publishedVersion && <button className={button} aria-expanded={historyOpen} onClick={() => setHistoryKey(historyOpen ? null : historyId)}>{historyOpen ? '收起历史' : '发布历史'}</button>}
                  </div>
                  {overview.historyAvailable && historyOpen && entry && <PublicationHistory
                    key={`${historyId}:${entry.publishedVersion}`} token={token} entry={entry} canManage={canManage} busy={busy}
                    restore={(targetVersion) => {
                      if (window.confirm(`将「${activeName}」的 v${targetVersion} 发布为新版本？现有草稿会保留。`)) {
                        void mutate({ ...revision, action: 'restore', targetVersion }, `「${activeName}」已恢复 v${targetVersion} 的内容。`);
                      }
                    }}
                  />}
                  {open && editing && (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <label className="text-sm">名称<input className={input} value={editing.form.name} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, name: e.target.value } })} /></label>
                      {KIND_FIELDS[group.kind].includes('category') && <label className="text-sm">分类<input className={input} value={editing.form.category} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, category: e.target.value } })} /></label>}
                      {KIND_FIELDS[group.kind].includes('description') && <label className="text-sm md:col-span-2">简介<input className={input} value={editing.form.description} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, description: e.target.value } })} /></label>}
                      {KIND_FIELDS[group.kind].includes('image') && <label className="text-sm md:col-span-2">卡片图片（站内路径，可先到素材库上传）<input className={input} placeholder="/api/commerce/shared-media/…" value={editing.form.image} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, image: e.target.value } })} /></label>}
                      {KIND_FIELDS[group.kind].includes('prompt') && <label className="text-sm md:col-span-2">点击卡片带入的提示语<textarea className={`${input} min-h-20`} value={editing.form.prompt} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, prompt: e.target.value } })} /></label>}
                      {KIND_FIELDS[group.kind].includes('stages') && <label className="text-sm md:col-span-2">创作步骤（每行一步）<textarea className={`${input} min-h-24`} value={editing.form.stages} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, stages: e.target.value } })} /></label>}
                      <label className="text-sm">排序（0-999，留空保持原顺序）<input className={input} type="number" min={0} max={999} value={editing.form.sortOrder} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, sortOrder: e.target.value } })} /></label>
                      <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.form.hidden} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, hidden: e.target.checked } })} /> 对会员隐藏</label>
                      <label className="text-sm md:col-span-2">变更说明<input className={input} value={editing.form.changeNote} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, changeNote: e.target.value } })} /></label>
                      <div className="md:col-span-2">
                        <button className={primary} disabled={busy} onClick={() => {
                          try {
                            void mutate({ ...identity, action: 'saveDraft', expectedUpdatedAt: editing.updatedAt, payload: payloadOf(group.kind, editing.form), changeNote: editing.form.changeNote }, `「${item.key}」草稿已保存，发布后才会对会员生效。`);
                          } catch (error) { setNotice((error as Error).message); }
                        }}>保存草稿</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {overview.unknownEntries.length > 0 && (
        <section className={box}>
          <h4 className="font-semibold text-amber-600">已失效的配置项</h4>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">这些条目已退出前台目录，记录仍可供排查。</p>
          <div className="mt-2 space-y-1 text-xs">
            {overview.unknownEntries.map((entry) => <p key={`${entry.entryKind}:${entry.entryKey}`}><code>{entry.entryKind}:{entry.entryKey}</code></p>)}
          </div>
        </section>
      )}
    </div>
  );
}

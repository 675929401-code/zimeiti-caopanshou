'use client';

import { useState } from 'react';
import type { CommerceModelKind, CommerceReleaseManifest } from '@/commerce/shared/configuration-types';

type Row = Record<string, unknown>;
type CollectionName = 'cardVersionIds' | 'promptVersionIds' | 'knowledgeDocumentIds' | 'operationRouteIds';
type Versions = Partial<Record<CollectionName, string[]>>;
type Data = {
  cardVersions: Row[];
  prompts: Row[];
  knowledge: Row[];
  routes: Row[];
  models: { id: string; kind: CommerceModelKind; displayName: string; available: boolean }[];
};

const sections = [
  { field: 'cardVersionIds', label: '卡片', collection: 'cardVersions', identity: 'card_id' },
  { field: 'promptVersionIds', label: '角色与提示词', collection: 'prompts', identity: 'prompt_key' },
  { field: 'knowledgeDocumentIds', label: '知识', collection: 'knowledge', identity: 'knowledge_key' },
  { field: 'operationRouteIds', label: '模型路由', collection: 'routes', identity: 'operation_id' },
] as const;
const kinds = { agent: '对话', image: '图片', video: '视频' } as const;

export function CommerceReleaseDraftPicker({ data, manifest, busy, create }: {
  data: Data;
  manifest?: CommerceReleaseManifest;
  busy: boolean;
  create: (versions: Versions, defaults: CommerceReleaseManifest['defaultModels']) => Promise<void>;
}) {
  const [versions, setVersions] = useState<Versions>({});
  const [defaults, setDefaults] = useState<CommerceReleaseManifest['defaultModels']>({});
  const count = Object.values(versions).reduce((sum, values) => sum + values.length, 0);

  return <div className="mt-4 space-y-3 rounded-xl border border-[var(--border)] p-4">
    <p className="text-sm text-[var(--muted-foreground)]">{manifest
      ? '候选继承当前已发布版本。只替换本次勾选的项目。'
      : '尚无当前发布。请选择首发需要的项目和默认模型。'}</p>
    {sections.map(({ field, label, collection, identity }) => {
      const activeIds = new Set(manifest?.[field] || []);
      const activeByKey = new Map(data[collection].filter(row => activeIds.has(String(row.id))).map(row => [String(row[identity]), row]));
      const drafts = new Map<string, Row>();
      for (const row of data[collection]) {
        if (!['draft', 'pending_validation', 'validated'].includes(String(row.status))) continue;
        const key = String(row[identity]);
        const active = activeByKey.get(key);
        if (active && Number(active.version) >= Number(row.version)) continue;
        if (!drafts.has(key) || Number(drafts.get(key)?.version) < Number(row.version)) drafts.set(key, row);
      }
      return <details key={field} className="rounded-lg border border-[var(--border)] p-2">
        <summary className="cursor-pointer text-sm font-medium">{label} · {drafts.size} 项待选</summary>
        <div className="mt-2 max-h-56 space-y-1 overflow-auto">
          {Array.from(drafts, ([key, row]) => {
            const id = String(row.id);
            const display = row.display as Row | undefined;
            const active = activeByKey.get(key);
            return <label key={id} className="flex items-center gap-2 px-1 py-1 text-sm">
              <input type="checkbox" checked={(versions[field] || []).includes(id)} onChange={(event) => {
                const checked = event.target.checked;
                setVersions(previous => ({ ...previous, [field]: checked
                  ? [...(previous[field] || []), id]
                  : (previous[field] || []).filter(value => value !== id) }));
              }} />
              <span>{field==='promptVersionIds'&&key.startsWith('role.')?'角色 · ':''}{String(display?.name || row.label || row.name || key)} · {active ? '生效 v' + active.version : '未发布'} → {row.enabled === false ? '停用草稿' : '草稿 v' + row.version}</span>
            </label>;
          })}
        </div>
      </details>;
    })}
    {!manifest && <div className="grid gap-2 sm:grid-cols-3">
      {(Object.keys(kinds) as CommerceModelKind[]).map(kind => <label key={kind} className="text-sm">
        {kinds[kind]}默认模型
        <select className="mt-1 block w-full rounded border border-[var(--border)] p-2" value={defaults[kind] || ''} onChange={event => setDefaults(previous => ({ ...previous, [kind]: event.target.value }))}>
          <option value="">请选择</option>
          {data.models.filter(model => model.kind === kind && model.available).map(model => <option key={model.id} value={model.id}>{model.displayName}</option>)}
        </select>
      </label>)}
    </div>}
    <button type="button" className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm text-white disabled:opacity-50"
      disabled={busy || !count || !manifest && Object.keys(kinds).some(kind => !defaults[kind as CommerceModelKind])}
      onClick={() => void create(versions, defaults)}>为已选 {count} 项创建候选</button>
  </div>;
}


export type CommerceChangedVersions = {
  cards: { added: string[]; removed: string[] };
  prompts: { added: string[]; removed: string[] };
  knowledge: { added: string[]; removed: string[] };
  routes: { added: string[]; removed: string[] };
};

export function CommerceReleaseChangedVersions({ data, diff }: { data: Data; diff: CommerceChangedVersions }) {
  const groups = [
    { label: '卡片', rows: data.cardVersions, changes: diff.cards },
    { label: '提示词', rows: data.prompts, changes: diff.prompts },
    { label: '知识', rows: data.knowledge, changes: diff.knowledge },
    { label: '模型路由', rows: data.routes, changes: diff.routes },
  ];
  return <div className="mt-2 space-y-2" aria-label="变更版本明细">
    {groups.map(({ label, rows, changes }) => {
      if (!changes.added.length && !changes.removed.length) return null;
      const byId = new Map(rows.map(row => [String(row.id), row]));
      return <div key={label}>
        <p className="font-medium">{label}</p>
        <ul className="mt-1 space-y-1 text-xs">
          {[...changes.removed.map(id => ({ id, change: '移除' })), ...changes.added.map(id => ({ id, change: '加入' }))].map(({ id, change }) => {
            const row = byId.get(id);
            const display = row?.display as Row | undefined;
            const name = display?.name || row?.name || row?.label || row?.operation_id;
            return <li key={change + id} className="break-all" title={id}>
              {change} {row ? `${String(name || '未命名')} · v${String(row.version)}` : `版本 ${id}（名称暂不可读取）`}
            </li>;
          })}
        </ul>
      </div>;
    })}
  </div>;
}

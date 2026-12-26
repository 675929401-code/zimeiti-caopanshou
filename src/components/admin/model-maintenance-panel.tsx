import type { UnifiedModel } from "../unified-models-tab";
import { catalogIdentity } from "./model-catalog-display";
import { assignmentCount, checkLabel, defaultScope, type ModelCheck } from "./model-maintenance";
import s from "./model-catalog.module.css";

export function ModelFilters({ models, matching, filters, onChange, version, refresh, locked, pendingChecks }: {
  models: UnifiedModel[]; matching: number; filters: typeof defaultScope;
  onChange: (next: typeof defaultScope) => void; version: number | null; refresh: () => void;
  locked: boolean; pendingChecks: number;
}) {
  const vendors = [...new Set(models.map(m => catalogIdentity(m).provider).filter(Boolean))].sort((a,b) => a.localeCompare(b, "zh-CN"));
  return <div className={s.maintenance} data-model-maintenance="">
    <span role="status"><strong>{matching}</strong> / {models.length} 个模型</span>
    <select aria-label="供应商" value={filters.provider} onChange={e => onChange({ ...filters, provider: e.target.value })}>
      <option value="">全部供应商</option>
      {vendors.map(v => <option key={v} value={v}>{v}</option>)}
    </select>
    <select aria-label="分配情况" value={filters.assignment} onChange={e => onChange({ ...filters, assignment: e.target.value })}>
      <option value="">全部分配情况</option><option value="assigned">已有直接分配</option>
      <option value="none">无直接分配</option><option value="unknown">分配未知</option>
    </select>
    <label className={s.floor} title="显示至少一个可比计费档位低于指定毛利率的模型，仅用于筛选">
      毛利率低于
      <input aria-label="毛利率上限" value={filters.floor} type="number" min="0" max="100" step="any" placeholder="不限"
        onChange={event => onChange({ ...filters, floor: event.target.value })} />%
    </label>
    <button type="button" aria-pressed={filters.check} onClick={() => onChange({ ...filters, check: !filters.check })}
      title="缺少地址或凭据，或尚无可核实的成功记录">待检查 · {pendingChecks}</button>
    <span className={s.version}>{version ? "当前版本 v" + version : "版本待确认"}</span>
    <button type="button" onClick={refresh} disabled={locked} title="读取当前配置和验证记录，不生成内容">刷新并检查</button>
  </div>;
}

export function ModelStatus({ m, check, detail = false }: {m: UnifiedModel; check?: ModelCheck; detail?: boolean}) {
  const count = assignmentCount(m);
  const text = m.model_type === "text";
  const binding = count === null ? "分配未知" : count === 0 ? "无直接分配" : count + (text ? " 个智能体" : " 个工作台");
  const label = checkLabel(m, check);
  const at = text ? m.validation?.validated_at : check?.lastValidatedAt;
  const reason = text ? m.validation?.reason : check?.validationExplanation;
  if (!detail) return <small className={s.statusLine}>{label} · {binding}</small>;
  return <section>
    <h4>验证与影响范围</h4>
    <dl>
      <dt>通路状态</dt><dd>{label}{reason && " · " + reason}</dd>
      <dt>验证时间</dt><dd>{at ? new Date(at).toLocaleString("zh-CN",{ timeZone: "Asia/Shanghai", hour12: false }) + " 北京时间" : "暂无可用记录"}</dd>
      {m.validation?.latency_ms != null && <><dt>验证耗时</dt><dd>{m.validation.latency_ms} 毫秒</dd></>}
      <dt>直接分配</dt><dd>{binding}{m.impact?.workspaces?.length ? " · " + m.impact.workspaces.join("、") : ""}</dd>
    </dl>
    <p className={s.scopeNote}>{text ? "仅统计启用中的智能体直接绑定" : "按当前发布的工作台分配统计"}，不含用户临时选择或备用调用。验证记录仅供参考，刷新不会发起付费生成。</p>
  </section>;
}

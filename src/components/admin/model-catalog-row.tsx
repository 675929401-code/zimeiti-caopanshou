"use client";

import { useRef, useState } from "react";
import { ChevronDown, Globe } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { UnifiedModel } from "../unified-models-tab";
import { catalogIdentity, catalogPrice, catalogRates } from "./model-catalog-display";
import { grossRate, pricingIssue, type ModelCheck } from "./model-maintenance";
import { ModelStatus } from "./model-maintenance-panel";
import { publicBillingLabel } from "./public-billing-label";
import { ModelBadge } from "../model-badge";
import s from "./model-catalog.module.css";

interface RowProps {
  model: UnifiedModel;
  check?: ModelCheck;
  managed: boolean;
  sorting: boolean;
  checking: boolean;
  editingLocked: boolean;
  removing: boolean;
  ordering: boolean;
  onCheck: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ChannelTitle({ group }: { group: { id: string; label: string; name: string; models: UnifiedModel[] } }) {
  const first = group.models[0] && catalogIdentity(group.models[0]);
  const shared = first?.origin && group.models.every(m => catalogIdentity(m).origin === first.origin);
  return <div className={s.groupTitle}>
    <h4 id={"model-channel-" + group.id}>{group.label}</h4>
    {group.name && <span>{group.name}</span>}
    <span className={s.count}>{group.models.length} 个模型</span>
    {first && shared && <a href={first.origin} target="_blank" rel="noreferrer">
      <Globe size={14} aria-hidden />{first.host}
    </a>}
  </div>;
}

export function CatalogColumns() {
  return <div role="row" className={s.head}>
    {["模型名称", "分组", "成本", "售价", "价差", "操作"].map(title =>
      <span role="columnheader" key={title}>{title}</span>)}
  </div>;
}

function gapClass(value: number | null) {
  return value === null || value === 0 ? s.neutral : value < 0 ? s.loss : s.gain;
}

function specList(value: unknown) {
  return Array.isArray(value) ? value.filter(v => typeof v === "number" || typeof v === "string").join("、") : "";
}

export function ModelCatalogRow({ model: m, check, managed, sorting, checking, editingLocked, removing, ordering,
  onCheck, onEdit, onDelete }: RowProps) {
  const [details, setDetails] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const identity = catalogIdentity(m);
  const display = managed ? identity.display : identity.rawName;
  const rates = catalogRates(m);
  const rate = rates[0];
  const tiered = rates.length > 1;
  const cfg = m.api_protocol_config || {};
  const sizes = specList(cfg.supported_resolutions) || specList(m.supported_sizes) || String(cfg.default_resolution || m.default_size || "");
  const seconds = specList(cfg.supported_durations);
  const tokenText = m.model_type === "text" && (m.billing_mode === "token" || m.token_billing_enabled);
  const status = managed && !identity.host ? "缺少地址" : managed && !(check?.configured ?? m.api_key_configured) && identity.kind !== "selfhost" ? "未配密钥" : "";
  const full = managed && !sorting;
  const review = full ? pricingIssue(m, rates) : "";
  const role = full ? "cell" : undefined;
  const title = <><ModelBadge catalog className={s.logo} avatarUrl={m.icon_url} name={display} identity={[m.model_name]} />
    <span className={s.identity}>
      <span className={s.nameLine}><strong>{display}</strong>{status && <em>{status}</em>}{review && <em>{review}</em>}</span>
      {full && <ModelStatus m={m} check={check} />}
    </span></>;
  const openDetails = (trigger: HTMLButtonElement | null) => {
    returnTo.current = trigger;
    setDetails(true);
  };
  return <>
    <div role={role} className={s.titleCell}>
      {full && <button type="button" className={s.rateToggle} aria-expanded={expanded}
        aria-label={display + (expanded ? "，收起价格" : "，展开价格")} onClick={() => setExpanded(value => !value)}>
        <ChevronDown size={15} aria-hidden />
      </button>}
      {managed ? <button type="button" className={s.modelName} title={identity.rawName}
        aria-label={display + "，查看详情"} aria-haspopup="dialog" onClick={e => openDetails(e.currentTarget)}>{title}</button>
        : <div className={s.modelName}>{title}</div>}
      {full && tiered && <button type="button" className={s.tier} onClick={e => openDetails(e.currentTarget)}
        aria-haspopup="dialog" aria-label={display + "，查看全部价格"} title={rate.label + " · 查看全部 " + rates.length + " 项价格"}>
        <span>{rate.label}</span><ChevronDown size={12} aria-hidden />
      </button>}
    </div>
    {full && <>
      <div role="cell" className={s.groupName} title={identity.group}>{identity.groupLabel}</div>
      <div role="cell" className={s.cost} data-token-rate={rate.unit === "百万 Token" || undefined} data-label="成本">{catalogPrice(rate.cost, rate.unit)}</div>
      <div role="cell" className={s.sale} data-label="售价">{catalogPrice(rate.sale, rate.saleUnit)}</div>
      <div role="cell" data-label="价差" className={s.gap + " " + gapClass(rate.gap)}>{catalogPrice(rate.gap)}
        {rate.gap !== null && <small className={s.marginLine}>毛利 {grossRate(rate)}</small>}</div>
    </>}
    {!managed && <span className={s.publicPrice}>{publicBillingLabel(m)}</span>}
    {managed && <div role={role} className={s.actions} onPointerDown={e => e.stopPropagation()}>
      {m.model_type === "video" && <button type="button" aria-label={checking ? "检查中…" : "连接检查（不生成）"}
        title="检查连接，不生成视频" onClick={onCheck} disabled={checking}>{checking ? "检查中…" : "检查连接"}</button>}
      <button type="button" aria-haspopup="dialog" onClick={onEdit} disabled={editingLocked}>编辑</button>
      <button type="button" data-model-delete className={s.deleteAction} disabled={editingLocked || ordering || removing}
        aria-label={display + "，删除模型"} title={ordering ? "请先保存或放弃排序" : "删除模型"} onClick={onDelete}>
        {removing ? "删除中" : "删除"}
      </button>
    </div>}
    {full && expanded && <div role="cell" aria-colspan={6} className={s.rateRows}>
      {rates.map(r => <div key={r.label}>
        <strong>{r.label}</strong>
        <span>成本 {catalogPrice(r.cost, r.unit)}</span>
        <span>售价 {catalogPrice(r.sale, r.saleUnit)}</span>
        <span className={gapClass(r.gap)}>价差 {catalogPrice(r.gap)} · 毛利率 {grossRate(r)}</span>
      </div>)}
      {review === "缓存价差为负" ? <p>缓存读取售价按普通输入价封顶，低于配置的读取成本。请核对渠道账单中的缓存读取价与写入价。</p>
        : rates.some(r => r.gap !== null && r.gap < 0) && <p>有计费项售价低于配置成本，请核对该档报价。</p>}
      {tokenText && rates.some(r => r.label === "输出" && r.cost === 0) && <p>输出单价为零，请确认渠道是否仅按输入收费。</p>}
    </div>}
    {managed && details && <Sheet open onOpenChange={setDetails}>
      <SheetContent className={s.drawer} onCloseAutoFocus={e => {
        e.preventDefault();
        returnTo.current?.focus({ preventScroll: true });
      }}>
        <SheetHeader className={s.drawerHeader}>
          <SheetTitle>{display}</SheetTitle>
          <SheetDescription>{identity.code || identity.rawName}</SheetDescription>
        </SheetHeader>
        <section>
          <h4>价格明细</h4>
          <table>
            <thead><tr><th>计费项</th><th>成本</th><th>售价</th><th>价差</th><th>毛利率</th></tr></thead>
            <tbody>{rates.map((r, index) => <tr key={index}>
              <td>{r.label}<small>{r.unit === r.saleUnit ? "元 /" + r.unit : "元 /次"}</small></td>
              <td>{catalogPrice(r.cost)}</td><td>{catalogPrice(r.sale, r.saleUnit === r.unit ? "" : r.saleUnit)}</td>
              <td className={gapClass(r.gap)}>{catalogPrice(r.gap)}</td>
              <td className={gapClass(r.gap)}>{grossRate(r)}</td>
            </tr>)}</tbody>
          </table>
          <p className={s.scopeNote}>毛利率按同一计价单位的价差除以售价计算，未扣赠送、折扣与手续费。单位不同或售价为零时不显示比例。</p>
        </section>
        <ModelStatus m={m} check={check} detail />
        <section>
          <h4>模型配置</h4>
          <dl>
            <dt>完整名称</dt><dd>{identity.rawName}</dd>
            <dt>渠道</dt><dd>{identity.provider}</dd>
            <dt>分组</dt><dd>{identity.group}</dd>
            <dt>站点</dt><dd>{identity.origin ? <a href={identity.origin} target="_blank" rel="noreferrer">{identity.host}</a> : "—"}</dd>
            <dt>接口协议</dt><dd>{m.protocol_type || m.protocol || String(cfg.protocol || "—")}</dd>
            <dt>密钥</dt><dd>{(check?.configured ?? m.api_key_configured) ? "已配置" : "未配置"}</dd>
            {sizes && <><dt>分辨率</dt><dd>{sizes}</dd></>}
            {m.model_type === "video" && <>
              {seconds ? <><dt>时长</dt><dd>{seconds} 秒</dd></> : <>
                {m.duration_seconds && <><dt>默认时长</dt><dd>{m.duration_seconds} 秒</dd></>}
                {m.max_duration && <><dt>最长时长</dt><dd>{m.max_duration} 秒</dd></>}
              </>}
              {m.supports_image_input != null && <><dt>参考图</dt><dd>{m.requires_image ? "必需" : m.supports_image_input ? "支持" : "不支持"}</dd></>}
            </>}
            {m.category && <><dt>分类</dt><dd>{m.category}</dd></>}
            {m.description && <><dt>说明</dt><dd>{m.description}</dd></>}
            {m.image_parsing && m.image_parsing !== "none" && <><dt>图片解析</dt><dd>{m.image_parsing === "reverse" ? "逆向" : m.image_parsing === "gpt_vision" ? "GPT Vision" : "全局"}</dd></>}
            {m.file_parsing && m.file_parsing !== "none" && <><dt>文件解析</dt><dd>{m.file_parsing === "reverse" ? "逆向" : "向量"}</dd></>}
            {!!m.frequency_limit && m.frequency_limit > 0 && <><dt>调用频率</dt><dd>{m.frequency_limit} 次 /小时</dd></>}
          </dl>
        </section>
      </SheetContent>
    </Sheet>}
  </>;
}

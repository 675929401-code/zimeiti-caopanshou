"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Bell, CalendarDays, Check, ChevronRight, Coins, Gift, LockKeyhole, Plus, RefreshCw, Search, UserRoundPlus, Wallet, Zap } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import styles from "./member-package-template-manager.module.css";

type PackageTemplate = {
  key: string;
  version: number;
  name: string;
  description: string;
  membershipStatus: "trial" | "active";
  durationDays: number;
  credits: number;
  cashAmount: number;
  featureNavigationKeys: string[];
  agentNavigationKeys: string[];
};

type Draft = Omit<PackageTemplate, "key" | "version" | "durationDays" | "credits" | "cashAmount"> & {
  durationDays: string;
  credits: string;
  cashAmount: string;
};

type Resource = { key: string; label: string; publishedLabels?: string[]; categoryNames?: string[]; available?: boolean };
type TemplateSelection = Pick<PackageTemplate, "key" | "version">;
type Member = { id: string; name: string; account: string; search: string; membership: string };
type RegistrationAutomation = {
  enabled: boolean;
  revision: number;
  profileKey: string;
  profileVersion: number;
  packageName: string;
  durationDays: number;
  credits: number;
  cashAmount: number;
};
type RunSummary = { total: number; sampleSize: number; failed: number; duplicateIP:number|null; unverifiedIP:number|null };

function draftFromTemplate(template: PackageTemplate): Draft {
  return {
    name: template.name,
    description: template.description,
    membershipStatus: template.membershipStatus,
    durationDays: String(template.durationDays),
    credits: String(template.credits),
    cashAmount: String(template.cashAmount),
    featureNavigationKeys: [...template.featureNavigationKeys],
    agentNavigationKeys: [...template.agentNavigationKeys],
  };
}

function benefitText(values: Pick<PackageTemplate, "credits" | "cashAmount">) {
  const credit = values.credits > 0 ? values.credits.toLocaleString() + " 积分" : "";
  const cash = values.cashAmount > 0 ? "¥" + values.cashAmount.toFixed(2) + " 现金" : "";
  return [credit, cash].filter(Boolean).join(" · ") || "无额外赠送";
}

function termText(status: "trial" | "active", days: number) {
  return status === "trial" ? days + " 天试用" : days ? days + " 天正式会员" : "长期正式会员";
}

function PermissionOptions({ label, options, selected, onToggle }: {
  label: string;
  options: Resource[];
  selected: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <div className={styles.permissionGroup}>
      <div className={styles.groupHeading}>
        <h4>{label}</h4>
        <span>{options.filter(option => selected.includes(option.key)).length} / {options.length} 已开放</span>
      </div>
      <div className={styles.options}>
        {options.filter(option => option.available !== false || selected.includes(option.key)).map(option => {
          const checked = selected.includes(option.key);
          return <label key={option.key} className={styles.option} data-checked={checked}>
            <input type="checkbox" checked={checked} onChange={() => onToggle(option.key)} />
            <span>{option.label}{option.available === false ? "（已下架）" : ""}</span>
          </label>;
        })}
      </div>
    </div>
  );
}

function PermissionSummary({ label, options, selected }: { label: string; options: Resource[]; selected: string[] }) {
  const allowed = options.filter(option => selected.includes(option.key));
  const opened = allowed.filter(option => option.available !== false).length;
  return (
    <div>
      <div className={styles.groupHeading}><h5>{label}</h5><span>{opened} 项已开放</span></div>
      {allowed.length ? <ul className={styles.scopeTags}>
        {allowed.map(option => <li key={option.key}>{option.label}{option.available === false ? "（已下架）" : ""}</li>)}
      </ul> : <p className={styles.hint}>{selected.length ? "目录暂不可用" : "暂无开放项目"}</p>}
    </div>
  );
}

export function MemberPackageTemplateManager({
  token, canManage, onUnlock, onOpenInvitations, onDirtyChange, delivery,
}: {
  token: string | null;
  canManage: boolean;
  onUnlock: () => void;
  onOpenInvitations?: () => void;
  onDirtyChange: (dirty: boolean) => void;
  delivery?: {
    members: Member[];
    status: "ready" | "loading" | "unavailable";
    reload: () => void;
    onChoose: (id: string, template: TemplateSelection) => void;
    result?: { text: string; onOpenHistory?: () => void };
  };
}) {
  const [templates, setTemplates] = useState<PackageTemplate[]>([]);
  const [features, setFeatures] = useState<Resource[]>([]);
  const [agents, setAgents] = useState<Resource[]>([]);
  const [unlinkedCategories, setUnlinkedCategories] = useState<string[]>([]);
  const [resourceReadComplete, setResourceReadComplete] = useState(true);
  const [selectedKey, setSelectedKey] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const overviewTitle = useRef<HTMLHeadingElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [automation, setAutomation] = useState<RegistrationAutomation | null>(null);
  const [runs, setRuns] = useState<RunSummary | null>(null);
  const [automationLoading, setAutomationLoading] = useState(true);
  const [automationError, setAutomationError] = useState("");
  const [automationBusy, setAutomationBusy] = useState(false);
  const [automationConfirm, setAutomationConfirm] = useState<RegistrationAutomation | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingReadback, setPendingReadback] = useState<TemplateSelection | null>(null);
  const saveAttempt = useRef<{ signature: string; profileKey: string; requestKey: string } | null>(null);
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [chooserOpen, setChooserOpen] = useState(false);
  const [query, setQuery] = useState("");

  const loadCatalog = useCallback(async (preferredKey?: string, expectedVersion?: number) => {
    if (!token) return null;
    setLoading(true);
    setCatalogError("");
    try {
      const response = await fetch("/api/admin/member-packages", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "读取套餐失败");
      if (!Array.isArray(payload.templates) || !Array.isArray(payload.resources?.features) || !Array.isArray(payload.resources?.agents)) {
        throw new Error("套餐数据不完整，请重试。");
      }
      const next = payload.templates as PackageTemplate[];
      const selected = next.find(item => item.key === preferredKey);
      if (expectedVersion && (!selected || selected.version < expectedVersion)) throw new Error("新版暂未读回，请重新读取。");
      const current = selected ?? next[0];
      setTemplates(next);
      setFeatures(payload.resources.features);
      setAgents(payload.resources.agents);
      setUnlinkedCategories(payload.resources.unlinkedCategoryNames ?? []);
      setResourceReadComplete(payload.resources.navigationRead === true && payload.resources.categoriesRead === true);
      setSelectedKey(current?.key ?? "");
      setDraft(current ? draftFromTemplate(current) : null);
      setCreating(false);
      if (expectedVersion) setPendingReadback(null);
      return current ?? null;
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : "读取套餐失败");
      return null;
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadAutomation = useCallback(async () => {
    if (!token) return null;
    setAutomationLoading(true);
    setAutomationError("");
    try {
      const response = await fetch("/api/admin/member-packages/automation", {
        headers: { Authorization: "Bearer " + token }, cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.automation) throw new Error(payload.error || "自动发放状态暂不可用");
      setAutomation(payload.automation);
      setRuns(payload.recentRuns ?? null);
      return payload.automation as RegistrationAutomation;
    } catch (error) {
      setAutomationError(error instanceof Error ? error.message : "读取自动发放状态失败");
      return null;
    } finally {
      setAutomationLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadCatalog();
    void loadAutomation();
  }, [loadCatalog, loadAutomation]);

  const selected = templates.find(template => template.key === selectedKey);
  const durationDays = Number(draft?.durationDays);
  const credits = Number(draft?.credits);
  const cashAmount = Number(draft?.cashAmount);
  const errors = {
    name: !draft?.name.trim(),
    days: !draft?.durationDays.trim() || !Number.isInteger(durationDays) || durationDays < 0 || durationDays > 36_500 || (draft.membershipStatus === "trial" && durationDays === 0),
    credits: !draft?.credits.trim() || !Number.isFinite(credits) || credits < 0 || credits > 1_000_000_000,
    cash: !draft?.cashAmount.trim() || !Number.isFinite(cashAmount) || cashAmount < 0 || cashAmount > 100_000_000,
  };
  const fixedTrial = selectedKey === "trial_member";
  const valid = !Object.values(errors).some(Boolean) && (!fixedTrial || draft?.membershipStatus === "trial");
  const dirty = Boolean(draft && (creating || (selected && JSON.stringify(draft) !== JSON.stringify(draftFromTemplate(selected)))));
  const busy = loading || saving || automationBusy || Boolean(pendingReadback);
  const showEditor = canManage && editing;
  const permissionPreview = showEditor ? draft : selected;
  const queryTerm = query.trim().toLocaleLowerCase();
  const eligible = delivery?.members.filter(member => !queryTerm || member.search.includes(queryTerm)) ?? [];

  useEffect(() => { onDirtyChange(dirty || saving || Boolean(pendingReadback)); }, [dirty, saving, pendingReadback, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (canManage) return;
    setChooserOpen(false);
    setAutomationConfirm(null);
  }, [canManage]);

  function applySelection(template?: PackageTemplate) {
    setEditing(false);
    setCreating(false);
    setSelectedKey(template?.key || "");
    setDraft(template ? draftFromTemplate(template) : null);
    setSaveError("");
    setMessage("");
  }

  function chooseTemplate(template: PackageTemplate) {
    if (busy || selectedKey === template.key) return;
    if (!dirty || window.confirm("当前套餐还有未保存的修改。放弃修改并切换套餐？")) applySelection(template);
  }

  function startCreating() {
    if (!canManage) { onUnlock(); return; }
    if (creating || (dirty && !window.confirm("当前套餐还有未保存的修改。放弃修改并新建套餐？"))) return;
    setEditing(true);
    setCreating(true);
    setSelectedKey("");
    setDraft({ name: "", description: "", membershipStatus: "trial", durationDays: "7", credits: "0", cashAmount: "0", featureNavigationKeys: [], agentNavigationKeys: [] });
    setSaveError("");
    setMessage("");
    requestAnimationFrame(() => nameField.current?.focus());
  }

  function updateDraft(patch: Partial<Draft>) {
    setDraft(current => current ? { ...current, ...patch } : current);
  }

  function setPermission(field: "featureNavigationKeys" | "agentNavigationKeys", key: string, options: Resource[]) {
    if (!draft) return;
    const order = [...new Set([...options.map(option => option.key), ...draft[field]])];
    const selectedKeys = new Set(draft[field]);
    if (selectedKeys.has(key)) selectedKeys.delete(key);
    else selectedKeys.add(key);
    updateDraft({ [field]: order.filter(item => selectedKeys.has(item)) });
  }

  async function refreshCatalog() {
    if (dirty && !pendingReadback && !window.confirm("重新读取会放弃当前未保存的修改。继续读取？")) return;
    setSaveError("");
    const current = await loadCatalog(pendingReadback?.key || selectedKey, pendingReadback?.version);
    if (current) {
      setEditing(false);
      setMessage(pendingReadback ? "已核对服务器上的套餐版本。" : "套餐和权限目录已更新。");
    }
  }

  async function saveTemplate() {
    if (!token || !showEditor || !draft || !dirty || !valid || busy || catalogError || !resourceReadComplete) return;
    const values = {
      name: draft.name.trim(), description: draft.description.trim(), membershipStatus: draft.membershipStatus,
      durationDays, credits, cashAmount, featureNavigationKeys: draft.featureNavigationKeys, agentNavigationKeys: draft.agentNavigationKeys,
    };
    const signature = JSON.stringify([selectedKey, values]);
    if (!window.confirm(creating ? "创建「" + values.name + "」套餐？创建后可选择会员发放。" : "保存「" + values.name + "」的新版本？此版本用于之后发放，已发放的权益按原记录生效。")) return;
    if (saveAttempt.current?.signature !== signature) {
      const profileKey = selectedKey || "custom_" + crypto.randomUUID().replaceAll("-", "").slice(0, 24);
      saveAttempt.current = { signature, profileKey, requestKey: "member-package-template:" + profileKey + ":" + crypto.randomUUID() };
    }
    const { profileKey, requestKey } = saveAttempt.current;
    setSaving(true);
    setSaveError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/member-packages", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "Idempotency-Key": requestKey },
        body: JSON.stringify({ profileKey, ...values }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "保存未确认，请重试。");
      const version = Number(payload.receipt?.version);
      if (payload.receipt?.profile_key !== profileKey || !Number.isInteger(version) || version < 1) throw new Error("未收到完整保存回执，请重试核对。");
      setPendingReadback({ key: profileKey, version });
      const current = await loadCatalog(profileKey, version);
      if (current) {
        setEditing(false);
        requestAnimationFrame(() => overviewTitle.current?.focus());
        saveAttempt.current = null;
        setMessage(current.version === version ? "已保存「" + current.name + "」第 " + version + " 版。" : "本次已保存第 " + version + " 版，当前目录已更新到第 " + current.version + " 版。");
      }
      if (profileKey === "trial_member") void loadAutomation();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存未确认，请重试。");
    } finally {
      setSaving(false);
    }
  }

  async function toggleAutomation() {
    if (!canManage || !token || !automationConfirm || automationBusy || automationLoading || saving) return;
    const enabled = !automationConfirm.enabled;
    setAutomationConfirm(null);
    setAutomationBusy(true);
    setAutomationError("");
    try {
      const fresh = await loadAutomation();
      if (!fresh) return;
      if (fresh.revision !== automationConfirm.revision || (enabled && fresh.profileVersion !== automationConfirm.profileVersion)) {
        setAutomationError("设置或体验包刚刚更新，请重新核对后再确认。");
        return;
      }
      const key = "invited-registration-package-toggle:" + crypto.randomUUID();
      const response = await fetch("/api/admin/member-packages/automation", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "Idempotency-Key": key },
        body: JSON.stringify({ enabled }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "开关保存失败");
      const current = await loadAutomation();
      if (current && current.enabled !== enabled) setAutomationError("开关状态已变化，请重新读取核对。");
    } catch (error) {
      setAutomationError(error instanceof Error ? error.message : "开关保存失败");
    } finally {
      setAutomationBusy(false);
    }
  }

  if (!token) return <p role="status">请先登录管理员账号。</p>;

  return (
    <div className={styles.page} data-testid="member-package-template-manager">
      <header className={styles.header}>
        <div>
          <h2>权益与礼包</h2>
          <p>管理会员套餐、发放方式和到账通知。</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.secondary} onClick={() => void refreshCatalog()} disabled={loading || saving} title="重新读取套餐与权限目录"><RefreshCw size={15} aria-hidden="true" />同步权限目录</button>
          <button type="button" className={styles.primary} data-testid="create-member-package-template" onClick={startCreating} disabled={busy || creating || Boolean(catalogError)}><Plus size={16} aria-hidden="true" />新增套餐</button>
        </div>
      </header>

      <Dialog open={canManage && Boolean(automationConfirm)} onOpenChange={open => { if (!open) setAutomationConfirm(null); }}>
        {automationConfirm && <DialogContent className={styles.chooser}>
          <DialogHeader>
            <DialogTitle>{automationConfirm.enabled ? "关闭新人体验包自动发放？" : "开启新人体验包自动发放？"}</DialogTitle>
            <DialogDescription>{automationConfirm.enabled
              ? "关闭后，新受邀会员的体验包可在「邀请关系」手动发放。"
              : "开启后，通过邀请码注册并通过校验的新人会收到体验包和站内到账提醒。"
            }</DialogDescription>
          </DialogHeader>
          {!automationConfirm.enabled && <div className={styles.confirmSummary}>
            <strong>{automationConfirm.packageName} · 第 {automationConfirm.profileVersion} 版</strong>
            <span>{termText("trial", automationConfirm.durationDays)} · {benefitText(automationConfirm)}</span>
            <small>后续注册按当时已保存的体验包版本发放。</small>
          </div>}
          <div className={styles.dialogActions}>
            <button type="button" className={styles.secondary} onClick={() => setAutomationConfirm(null)}>取消</button>
            <button type="button" className={styles.primary} onClick={() => void toggleAutomation()}>
              {automationConfirm.enabled ? "确认关闭" : "确认开启"}
            </button>
          </div>
        </DialogContent>}
      </Dialog>

      {delivery?.result && <div className={styles.receipt} data-testid="benefit-delivery-result" role="status">
        <Check size={17} aria-hidden="true" /><span>{delivery.result.text}</span>
        {delivery.result.onOpenHistory && <button type="button" className={styles.link} onClick={delivery.result.onOpenHistory}>查看发放与到账记录 <ChevronRight size={15} aria-hidden="true" /></button>}
      </div>}
      {catalogError && <p role="alert" className={styles.error}>{catalogError}</p>}
      {message && <p role="status" className={styles.receipt}><Check size={17} aria-hidden="true" />{message}</p>}

      <div className={styles.workspace} aria-busy={loading}>
        <aside className={styles.catalog} aria-label="套餐列表">
          <h3>会员套餐 <span>{templates.length}</span></h3>
          {loading && templates.length === 0 && <p role="status">正在读取套餐…</p>}
          {!loading && !catalogError && templates.length === 0 && <p>暂无套餐。点击「新增套餐」创建。</p>}
          {templates.map(template => (
            <button key={template.key} type="button" className={styles.template} aria-pressed={template.key === selectedKey} disabled={busy}
              onClick={() => chooseTemplate(template)}>
              <span className={styles.templateIcon} data-member-kind={template.membershipStatus} aria-hidden="true">
                {template.membershipStatus === "trial" ? <Gift size={17} /> : <BadgeCheck size={17} />}
              </span>
              <span className={styles.templateText}>
                <span className={styles.templateName}>{template.name}</span>
                <span className={styles.templateTerm}>{termText(template.membershipStatus, template.durationDays)}</span>
              </span>
              <ChevronRight className={styles.templateArrow} size={15} aria-hidden="true" />
            </button>
          ))}
        </aside>

        {draft && (selected || creating) ? <section className={styles.editor} aria-label={creating ? "新增套餐" : "套餐配置"}>
          <div className={styles.editorHeader}>
            <div>
              <h3 ref={overviewTitle} tabIndex={-1}>{creating ? "新增套餐" : selected?.name}</h3>
              {selected && <p><span className={styles.version}>第 {selected.version} 版</span>
                <span>{showEditor ? "正在编辑" : selected.membershipStatus === "trial" ? "试用会员" : "正式会员"}</span>
              </p>}
            </div>
            <div className={styles.actions}>
            {!canManage && <button type="button" className={styles.secondary} data-testid="benefits-locked" onClick={onUnlock}><LockKeyhole size={15} aria-hidden="true" />解锁后操作</button>}
            {canManage && selected && !showEditor && <button type="button" className={styles.secondary} disabled={busy || Boolean(catalogError)} onClick={() => {
              setEditing(true);
              requestAnimationFrame(() => nameField.current?.focus());
            }}>编辑套餐</button>}
            </div>
          </div>

          {!showEditor && selected && <div className={styles.overview} data-testid="package-overview">
            <dl className={styles.entitlements} aria-label="会员到账权益">
              <div><dt><CalendarDays size={15} aria-hidden="true" />会员期限</dt><dd>{selected.durationDays > 0 ? <>{selected.durationDays}<small>天</small></> : "长期"}</dd></div>
              <div><dt><Coins size={15} aria-hidden="true" />赠送积分</dt><dd>{selected.credits.toLocaleString()}</dd></div>
              <div><dt><Wallet size={15} aria-hidden="true" />赠送现金</dt><dd><small>¥</small>{selected.cashAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
            </dl>
            {selected.description && <p className={styles.packageDescription}>{selected.description}</p>}
            <section className={styles.scope} aria-label="会员使用范围">
              <h4>会员使用范围</h4>
              <div className={styles.scopeGroups}>
                <PermissionSummary label="业务功能" options={features} selected={selected.featureNavigationKeys} />
                <PermissionSummary label="智能体分类" options={agents} selected={selected.agentNavigationKeys} />
              </div>
            </section>
          </div>}

          {showEditor && <form onSubmit={event => { event.preventDefault(); void saveTemplate(); }} noValidate>
            <fieldset className={styles.fields} disabled={!canManage || busy || Boolean(catalogError)}>
              <div className={styles.basics}>
                <label className={styles.name}>套餐名称
                  <input ref={nameField} required value={draft.name} maxLength={120} aria-invalid={errors.name && dirty} onChange={event => updateDraft({ name: event.target.value })} />
                </label>
                <label>会员类型
                  <select value={draft.membershipStatus} disabled={fixedTrial && draft.membershipStatus === "trial"} onChange={event => {
                    const status = event.target.value as Draft["membershipStatus"];
                    updateDraft({ membershipStatus: status, durationDays: status === "trial" && durationDays <= 0 ? "7" : draft.durationDays });
                  }}>
                    <option value="trial">试用会员</option><option value="active" disabled={fixedTrial}>正式会员</option>
                  </select>
                </label>
                <label>有效天数
                  <input required type="number" min={draft.membershipStatus === "trial" ? 1 : 0} max={36500} step={1} value={draft.durationDays} aria-invalid={errors.days && dirty} onChange={event => updateDraft({ durationDays: event.target.value })} />
                  {draft.membershipStatus === "active" && <small>0 天表示长期有效</small>}
                </label>
                <label>赠送积分
                  <input required type="number" min={0} max={1_000_000_000} step="any" value={draft.credits} aria-invalid={errors.credits && dirty} onChange={event => updateDraft({ credits: event.target.value })} />
                </label>
                <label>赠送现金（元）
                  <input required type="number" min={0} max={100_000_000} step="any" value={draft.cashAmount} aria-invalid={errors.cash && dirty} onChange={event => updateDraft({ cashAmount: event.target.value })} />
                </label>
                <label className={styles.description}>套餐说明
                  <textarea rows={2} value={draft.description} maxLength={1000} onChange={event => updateDraft({ description: event.target.value })} />
                </label>
              </div>

              <div className={styles.preview}>
                <div className={styles.permissions}>
                  <div><h4>会员使用范围</h4><p>勾选后开放，新加入目录的权限默认关闭。</p></div>
                  <PermissionOptions label="业务功能" options={features} selected={draft.featureNavigationKeys} onToggle={key => setPermission("featureNavigationKeys", key, features)} />
                  <PermissionOptions label="智能体分类" options={agents} selected={draft.agentNavigationKeys} onToggle={key => setPermission("agentNavigationKeys", key, agents)} />
                </div>
                <aside className={styles.deliveryPreview} aria-label="会员到账预览">
                  <h4>会员到账预览</h4>
                  <dl>
                    <div><dt>会员期限</dt><dd>{errors.days ? "待填写" : termText(draft.membershipStatus, durationDays)}</dd></div>
                    <div><dt>赠送额度</dt><dd>{errors.credits || errors.cash ? "待填写" : benefitText({ credits, cashAmount })}</dd></div>
                    <div><dt>可用范围</dt><dd>{draft.featureNavigationKeys.length} 项业务功能 · {draft.agentNavigationKeys.length} 个智能体分类</dd></div>
                  </dl>
                  <p>{fixedTrial ? "开启自动发放后，新人注册使用此体验包的已保存版本。" : "保存后可选择会员发放。"}</p>
                </aside>
              </div>
            </fieldset>

            {saveError && <p className={styles.error} role="alert">{saveError}</p>}
            <footer className={styles.footer}>
              <div className={styles.saveState} aria-live="polite">
                {pendingReadback ? <>
                  <strong>已收到保存回执，等待核对新版</strong>
                  {catalogError && <button type="button" className={styles.link} onClick={() => void refreshCatalog()}>重新核对</button>}
                </> : <>
                  <strong>{dirty ? "有未保存修改" : "当前版本已保存"}</strong>
                  <span>{!valid && dirty ? "请检查套餐名称、有效天数与赠送额度。" : "新版用于之后发放，已发放的权益继续按原记录生效。"}</span>
                </>}
              </div>
              <div className={styles.actions}>
                <button type="button" className={styles.secondary} disabled={busy}
                  onClick={() => {
                    applySelection(creating ? templates[0] : selected);
                    requestAnimationFrame(() => overviewTitle.current?.focus());
                  }}>{creating ? "取消新增" : dirty ? "撤销修改" : "退出编辑"}</button>
                <button type="submit" data-testid="save-member-package-template" className={styles.primary}
                  disabled={!canManage || !dirty || !valid || busy || Boolean(catalogError) || !resourceReadComplete}>{saving ? "正在保存…" : creating ? "创建套餐" : "保存新版"}</button>
              </div>
            </footer>
          </form>}
          {permissionPreview && <details className={styles.resourceDetails}>
            <summary>查看完整权限目录</summary>
            {!resourceReadComplete && <p role="status">部分目录暂不可用，可用「同步权限目录」重试。</p>}
            <div className={styles.directoryGroups}>
              <div><h4>业务功能</h4><dl>
                {features.map(item => <div key={item.key}><dt>{item.label}</dt>
                  <dd>{permissionPreview.featureNavigationKeys.includes(item.key) ? "已开放" : "未开放"}{item.publishedLabels?.length ? " / " + item.publishedLabels.join("、") : ""}</dd>
                </div>)}
              </dl></div>
              <div><h4>智能体分类</h4><dl>
                {agents.filter(item => item.available !== false || permissionPreview.agentNavigationKeys.includes(item.key)).map(item => <div key={item.key}><dt>{item.label}</dt>
                  <dd>{item.available === false ? "已下架" : permissionPreview.agentNavigationKeys.includes(item.key) ? "已开放" : "未开放"}{item.categoryNames?.some(name => name !== item.label) ? " / " + item.categoryNames.filter(name => name !== item.label).join("、") : ""}</dd>
                </div>)}
                {unlinkedCategories.length > 0 && <div><dt>暂无会员可见智能体</dt><dd>{unlinkedCategories.join("、")}</dd></div>}
              </dl></div>
            </div>
          </details>}
        </section> : <section className={styles.empty}>{catalogError ? "套餐未能读取。请使用「同步权限目录」重试。" : loading ? "正在加载套餐配置…" : "选择已有套餐，或新增一个套餐。"}</section>}
      </div>

      <section className={styles.distribution} aria-labelledby="package-distribution-title">
        <header className={styles.distributionHeader}>
          <Bell size={17} aria-hidden="true" />
          <h3 id="package-distribution-title">发放与通知</h3>
        </header>
        <div className={styles.distributionGrid}>
          <div className={styles.manual}>
            <h4><UserRoundPlus size={17} className={styles.channelIcon} aria-hidden="true" />指定会员</h4>
            <p>{selected ? <>当前套餐 <strong>{selected.name} · 第 {selected.version} 版</strong></> : "选择已保存的套餐后可发放。"}</p>
            <p>核对收件人和到账内容后发放，可补充站内通知说明。</p>
            {canManage && selected && delivery && !showEditor && <Dialog open={canManage && chooserOpen} onOpenChange={open => {
              setChooserOpen(open);
              if (open) {
                setQuery("");
                if (delivery.status === "unavailable") delivery.reload();
              }
            }}>
              <DialogTrigger asChild>
                <button type="button" className={styles.primary} data-testid="benefit-issue-selected" disabled={busy || dirty || Boolean(catalogError)}>
                  <Gift size={16} aria-hidden="true" />选择会员发放
                </button>
              </DialogTrigger>
              <DialogContent className={styles.chooser}>
                <DialogHeader>
                  <DialogTitle>选择发放对象</DialogTitle>
                  <DialogDescription>{selected.name} · 第 {selected.version} 版 · {termText(selected.membershipStatus, selected.durationDays)} · {benefitText(selected)}</DialogDescription>
                </DialogHeader>
                <label className={styles.search}><Search size={16} aria-hidden="true" /><input type="search" aria-label="搜索发放对象" placeholder="姓名、账号、手机号或邮箱" value={query} onChange={event => setQuery(event.target.value)} /></label>
                <div className={styles.memberList}>
                  {delivery.status === "loading" ? <p role="status">正在读取会员名单…</p>
                    : delivery.status === "unavailable" ? <p role="alert">会员名单暂不可用。 <button type="button" className={styles.link} onClick={delivery.reload}>重试读取</button></p>
                    : eligible.length === 0 ? <p>{queryTerm ? "没有匹配的可发放账号。" : "暂无可发放的会员账号。"}</p>
                    : eligible.slice(0, 40).map(member => (
                      <button type="button" key={member.id} className={styles.member} onClick={() => {
                        setChooserOpen(false);
                        delivery.onChoose(member.id, { key: selected.key, version: selected.version });
                      }}>
                        <span><strong>{member.name}</strong><small>{member.account}</small></span>
                        <span>{member.membership}</span><ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                </div>
                {delivery.status === "ready" && eligible.length > 40 && <p className={styles.hint}>显示前 40 位，请按姓名或账号缩小范围。</p>}
              </DialogContent>
            </Dialog>}
            {!canManage && selected && delivery && <button type="button" className={styles.secondary} onClick={onUnlock}><LockKeyhole size={15} aria-hidden="true" />解锁后发放</button>}
            {canManage && showEditor && <p role="status">请先保存或退出编辑，再发放已保存的套餐。</p>}
          </div>

          <section className={styles.automation} aria-label="邀请码注册自动发放" data-testid="invited-registration-package-toggle">
            <div className={styles.autoBody}>
              <div className={styles.autoTitle}>
                <h4><Zap size={17} className={styles.channelIcon} aria-hidden="true" />新人体验包自动发放</h4>
                {!automationLoading && !automationError && automation && <span className={styles.state} data-enabled={automation.enabled}>{automation.enabled ? "已开启" : "已关闭"}</span>}
              </div>
              {automationError ? <p role="alert">{automationError} <button type="button" className={styles.link} onClick={() => void loadAutomation()} disabled={automationLoading}>重新读取</button></p>
                : automationLoading ? <p role="status">正在读取自动发放状态…</p>
                : automation && <>
                  <p>{automation.enabled ? "受邀新人通过注册校验后自动到账，并收到站内通知。" : "当前由管理员在邀请关系发放，到账后会发送站内通知。"}</p>
                  <div className={styles.autoMeta}>
                    <button type="button" className={styles.link} disabled={busy || selectedKey === automation.profileKey || !templates.some(item => item.key === automation.profileKey)} onClick={() => {
                      const template = templates.find(item => item.key === automation.profileKey);
                      if (template) chooseTemplate(template);
                    }}>{automation.packageName} · 第 {automation.profileVersion} 版</button>
                    <span>{termText("trial", automation.durationDays)} / {benefitText(automation)}</span>
                    {runs && <span>{runs.total} 条邀请发放记录</span>}
                    {runs && runs.duplicateIP != null && <span>同一 IP 重复申请 {runs.duplicateIP} 次</span>}
                    {runs && runs.unverifiedIP != null && <span>注册 IP 未核验 {runs.unverifiedIP} 次</span>}
                    {runs && runs.failed > 0 && <span className={styles.failed}>最近 {runs.sampleSize} 条有 {runs.failed} 条失败{onOpenInvitations && <>，<button className={styles.link} type="button" onClick={onOpenInvitations}>查看邀请关系</button></>}</span>}
                  </div>
                </>}
            </div>
            {automation && !automationError && <button
              type="button" role="switch" aria-label="邀请码注册自动发体验包" aria-checked={automation.enabled}
              data-testid="toggle-invited-registration-package" className={styles.toggle} onClick={() => {
                if (canManage) setAutomationConfirm(automation);
                else onUnlock();
              }}
              disabled={automationBusy || automationLoading || saving}
            ><span /></button>}
          </section>
        </div>
      </section>
    </div>
  );
}

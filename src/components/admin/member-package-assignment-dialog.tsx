"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Bell, Check, Gift, Loader2, PackageCheck, Save, ShieldCheck, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import styles from "./member-package-assignment-dialog.module.css";

export type MemberPackageAssignmentReceipt = {
  id: string;
  profile_key: string | null;
  profile_version: number | null;
  package_name: string;
  membership_status: "trial" | "active";
  duration_days: number;
  member_expires_at: string | null;
  credits: number;
  cash_amount: number;
  feature_navigation_keys: string[];
  agent_navigation_keys: string[];
  permission_revision: number;
  notification_id: string;
  created_at: string;
};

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

type ResourceOption = { key: string; label: string; route?: string; description?: string; available?: boolean };
type PermissionSnapshot = {
  revision?: number;
  integrityValid?: boolean;
  featureNavigationKeys?: string[];
  agentNavigationKeys?: string[];
};

type DeliveryResult = {
  receipt: {
    assignment_id: string;
    package_name: string;
    member_expires_at?: string | null;
    credits: number;
    cash_amount: number;
    notification_id?: string | null;
  };
  assignment?: { member_expires_at: string | null; created_at: string } | null;
  notification?: { title: string; content: string; created_at: string } | null;
};

type PackageForm = {
  name: string;
  description: string;
  membershipStatus: "trial" | "active";
  durationDays: string;
  credits: string;
  cashAmount: string;
  featureNavigationKeys: string[];
  agentNavigationKeys: string[];
  note: string;
};

function sameKeys(left: string[], right: string[]) {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}

function formatBeijing(value?: string | null) {
  if (!value) return "长期有效";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function formatBenefits(credits: number, cash: number) {
  return [
    credits > 0 ? `${credits.toLocaleString("zh-CN", { maximumFractionDigits: 6 })} 积分` : "",
    cash > 0 ? `¥${cash.toFixed(2)} 现金` : "",
  ].filter(Boolean).join("、");
}

function formFromTemplate(template: PackageTemplate): PackageForm {
  return {
    name: template.name,
    description: template.description,
    membershipStatus: template.membershipStatus,
    durationDays: String(template.durationDays),
    credits: String(template.credits),
    cashAmount: String(template.cashAmount),
    featureNavigationKeys: [...template.featureNavigationKeys],
    agentNavigationKeys: [...template.agentNavigationKeys],
    note: "",
  };
}

export function MemberPackageAssignmentDialog({
  open,
  token,
  recordId,
  userId,
  userName,
  userAccount,
  existingAssignment,
  initialTemplate,
  onClose,
  onChanged,
}: {
  open: boolean;
  token: string;
  recordId?: string | null;
  userId: string;
  userName: string;
  userAccount?: string | null;
  existingAssignment?: MemberPackageAssignmentReceipt | null;
  initialTemplate?: { key: string; version: number };
  onClose: () => void;
  onChanged: (message: string) => Promise<void>;
}) {
  const [templates, setTemplates] = useState<PackageTemplate[]>([]);
  const [features, setFeatures] = useState<ResourceOption[]>([]);
  const [agents, setAgents] = useState<ResourceOption[]>([]);
  const [permission, setPermission] = useState<PermissionSnapshot | null>(null);
  const [recipientLevel, setRecipientLevel] = useState<number | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [form, setForm] = useState<PackageForm | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"assign" | "template" | null>(null);
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [result, setResult] = useState<DeliveryResult | null>(null);
  const pendingKey = useRef<string | null>(null);
  const submitting = useRef(false);
  const stageHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (reviewing || result) stageHeading.current?.focus();
  }, [reviewing, result]);

  const load = useCallback(async (updatedKey?: string) => {
    if (!token || !userId) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ user_id: userId });
      if (recordId) params.set("invitation_record_id", recordId);
      const response = await fetch("/api/admin/member-packages?" + params, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "套餐模板读取失败");
      const nextTemplates = Array.isArray(payload.templates) ? payload.templates as PackageTemplate[] : [];
      setTemplates(nextTemplates);
      setFeatures(Array.isArray(payload.resources?.features) ? payload.resources.features : []);
      setAgents(Array.isArray(payload.resources?.agents) ? payload.resources.agents : []);
      setPermission(payload.permission || null);
      setRecipientLevel(typeof payload.recipientLevel === "number" ? payload.recipientLevel : null);
      const preferred = initialTemplate && !updatedKey
        ? nextTemplates.find(item => item.key === initialTemplate.key && item.version === initialTemplate.version)
        : nextTemplates.find(item => item.key === updatedKey) || nextTemplates.find(item => item.key === "trial_member") || nextTemplates[0];
      if (!preferred) {
        setSelectedKey("");
        setForm(null);
        throw new Error(!nextTemplates.length
          ? recordId ? "这位用户已领取礼包或成为会员。可在本条邀请中查看原记录。" : "当前没有更高等级的套餐可发放。充值和访问权限可在会员档案处理。"
          : "所选套餐版本已变化。请重新选择后发放。");
      }
      if (preferred) {
        setSelectedKey(preferred.key);
        setForm(formFromTemplate(preferred));
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "套餐模板读取失败");
    } finally {
      setLoading(false);
    }
  }, [token, userId, recordId, initialTemplate]);

  useEffect(() => {
    if (!open || existingAssignment) return;
    void load();
  }, [existingAssignment, load, open]);

  const selectedTemplate = templates.find((item) => item.key === selectedKey) || null;
  const templateOnly = Boolean(recordId) || (recipientLevel ?? 0) >= 2 || selectedTemplate?.key === "super_vip";
  const numericDuration = Number(form?.durationDays || 0);
  const numericCredits = Number(form?.credits || 0);
  const numericCash = Number(form?.cashAmount || 0);
  const valid = Boolean(form?.name.trim())
    && Number.isInteger(numericDuration)
    && numericDuration >= 0
    && numericDuration <= 36_500
    && (form?.membershipStatus !== "trial" || numericDuration > 0)
    && Number.isFinite(numericCredits) && numericCredits >= 0 && numericCredits <= 1_000_000_000
    && Number.isFinite(numericCash) && numericCash >= 0 && numericCash <= 100_000_000
    && permission?.integrityValid === true;
  const exactTemplate = Boolean(selectedTemplate && form
    && selectedTemplate.name === form.name.trim()
    && selectedTemplate.description === form.description.trim()
    && selectedTemplate.membershipStatus === form.membershipStatus
    && selectedTemplate.durationDays === numericDuration
    && selectedTemplate.credits === numericCredits
    && selectedTemplate.cashAmount === numericCash
    && sameKeys(selectedTemplate.featureNavigationKeys, form.featureNavigationKeys)
    && sameKeys(selectedTemplate.agentNavigationKeys, form.agentNavigationKeys));
  const vipTemplate = selectedTemplate?.key === "super_vip";
  const requiresSavedVip = vipTemplate && (!exactTemplate || form?.membershipStatus !== "active");

  const chooseTemplate = (template: PackageTemplate) => {
    if (busy) return;
    setSelectedKey(template.key);
    setForm(formFromTemplate(template));
    setError("");
  };

  const toggleKey = (field: "featureNavigationKeys" | "agentNavigationKeys", key: string) => {
    setForm((current) => current ? {
      ...current,
      [field]: current[field].includes(key)
        ? current[field].filter((item) => item !== key)
        : [...current[field], key],
    } : current);
  };

  const saveTemplateVersion = async () => {
    if (!form || !selectedTemplate || !valid || busy) return;
    if (selectedTemplate.key === "trial_member" && form.membershipStatus !== "trial") {
      setError("新人自动发放使用的体验包模板必须保留试用类型。可以在本次发放中单独使用正式会员类型。");
      return;
    }
    if ((selectedTemplate.key === "super_vip" || selectedTemplate.key === "formal_member") && form.membershipStatus !== "active") {
      setError("正式会员和超级 VIP 套餐须保留完整开通类型。");
      return;
    }
    if (!confirm(`把当前配置保存为“${selectedTemplate.name}”的新版本？\n已开通会员仍保留原权限，新版本只影响以后选择该模板的操作。`)) return;
    setBusy("template");
    setError("");
    try {
      const idempotencyKey = `member-package-template:${selectedTemplate.key}:${crypto.randomUUID()}`;
      const response = await fetch("/api/admin/member-packages", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          profileKey: selectedTemplate.key,
          name: form.name.trim(),
          description: form.description.trim(),
          membershipStatus: form.membershipStatus,
          durationDays: numericDuration,
          credits: numericCredits,
          cashAmount: numericCash,
          featureNavigationKeys: form.featureNavigationKeys,
          agentNavigationKeys: form.agentNavigationKeys,
          idempotencyKey,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "模板保存失败");
      await load(selectedTemplate.key);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "模板保存失败");
    } finally {
      setBusy(null);
    }
  };

  const amountCopy = formatBenefits(numericCredits, numericCash);
  const durationCopy = numericDuration > 0 ? `自发放起 ${numericDuration} 天` : "长期有效";
  const noticeTitle = `「${form?.name.trim() || "会员套餐"}」已开通`;
  const noticeBody = form
    ? `管理员已为你开通“${form.name.trim()}”。${numericDuration ? `有效期 ${durationCopy}。` : "长期有效。"}${amountCopy ? `同时到账 ${amountCopy}。` : ""}功能权限已经生效，无需再次领取。`
    : "";
  const removedFeatures = features.filter(item => permission?.featureNavigationKeys?.includes(item.key) && !form?.featureNavigationKeys.includes(item.key));
  const removedAgents = agents.filter(item => permission?.agentNavigationKeys?.includes(item.key) && !form?.agentNavigationKeys.includes(item.key));

  const assignPackage = async () => {
    if (!form || !valid || !reviewing || requiresSavedVip || (templateOnly && !exactTemplate) || busy || submitting.current) return;
    submitting.current = true;
    setBusy("assign");
    setError("");
    const idempotencyKey = pendingKey.current ?? `member-package-assignment:${recordId || userId}:${crypto.randomUUID()}`;
    pendingKey.current = idempotencyKey;
    try {
      const response = await fetch("/api/admin/member-packages/assign", {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          userId,
          invitationRecordId: recordId || null,
          profileKey: exactTemplate ? selectedTemplate?.key : null,
          profileVersion: exactTemplate ? selectedTemplate?.version : null,
          packageName: form.name.trim(),
          membershipStatus: form.membershipStatus,
          durationDays: numericDuration,
          credits: numericCredits,
          cashAmount: numericCash,
          featureNavigationKeys: form.featureNavigationKeys,
          agentNavigationKeys: form.agentNavigationKeys,
          expectedPermissionRevision: Number(permission?.revision || 0),
          note: form.note.trim(),
          idempotencyKey,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status >= 500 || !payload?.error || uncertain) {
          setUncertain(true);
          setError(payload?.error ? `${payload.error}。请用本次编号核对结果。` : "暂时无法确认发放结果。请用本次编号核对。");
          return;
        }
        pendingKey.current = null;
        setError(payload.error);
        return;
      }
      if (payload?.success !== true || !payload.receipt?.assignment_id) throw new Error("发放回执不完整");
      setResult(payload as DeliveryResult);
      setUncertain(false);
      pendingKey.current = null;
      try {
        await onChanged(`已给 ${userName} 发放「${payload.receipt.package_name}」${payload.receipt.notification_id ? "，已写入站内通知" : ""}`);
      } catch {
        setError("发放已生效。后台列表暂未更新，可稍后在会员档案核对。");
      }
    } catch {
      setUncertain(true);
      setError("暂时无法确认发放结果。请用本次编号核对。");
    } finally {
      submitting.current = false;
      setBusy(null);
    }
  };

  const requestClose = () => {
    if (busy) return;
    if (uncertain && !window.confirm("发放结果还未确认。关闭后请先在会员档案核对这次发放，再决定是否重新发放。确认关闭？")) return;
    onClose();
  };

  const notificationPreview = (editable = false) => (
    <aside className={styles.preview} aria-label="会员到账通知预览" data-testid="member-package-notice-preview">
      <h3><Bell size={17} aria-hidden="true" />到账通知预览</h3>
      <div className={styles.message}>
        <strong>{noticeTitle}</strong>
        <p>{noticeBody}</p>
        {form?.note.trim() && <p className={styles.note}><strong>说明</strong>{form.note.trim()}</p>}
      </div>
      <p>会员可在「个人中心 → 通知中心」查看。{numericDuration > 0 && "具体到期时间以发放回执为准。"}</p>
      {editable && form && <label className={styles.noteField}>
        通知补充说明 <span>选填</span>
        <textarea value={form.note} maxLength={2000} rows={4} onChange={event => setForm({ ...form, note: event.target.value })}
          placeholder="例如本次发放的原因或使用说明" />
        <span className={styles.characterCount}>{form.note.length} / 2000</span>
      </label>}
    </aside>
  );

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) requestClose(); }}>
      <DialogContent showCloseButton={false} className={styles.dialog} onPointerDownOutside={event => event.preventDefault()}>
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            <DialogTitle>发放会员套餐</DialogTitle>
            <DialogDescription>收件人 <strong>{userName}</strong>{userAccount && userAccount !== userName ? <> · {userAccount}</> : null}</DialogDescription>
          </div>
          <button type="button" onClick={requestClose} disabled={Boolean(busy)} className={styles.close} aria-label="关闭套餐窗口"><X size={17} /></button>
          {!existingAssignment || result ? <ol className={styles.steps} aria-label="发放进度">
            {["发放设置", "核对发放", "发放结果"].map((step, index) => <li key={step} aria-current={index === (result ? 2 : reviewing ? 1 : 0) ? "step" : undefined}>{step}</li>)}
          </ol> : null}
        </header>

        <div className={styles.body}>
          {result ? (
            <div className={styles.columns} data-testid="member-package-delivery-receipt">
              <section className={styles.summary}>
                <h3 ref={stageHeading} tabIndex={-1}><BadgeCheck size={21} aria-hidden="true" />发放已生效</h3>
                <dl>
                  <div><dt>会员</dt><dd>{userName}</dd></div>
                  <div><dt>套餐</dt><dd>{result.receipt.package_name}</dd></div>
                  <div><dt>到账权益</dt><dd>{formatBenefits(Number(result.receipt.credits || 0), Number(result.receipt.cash_amount || 0)) || "会员资格与功能权限"}</dd></div>
                  <div><dt>有效期</dt><dd>{result.assignment ? formatBeijing(result.assignment.member_expires_at) : result.receipt.member_expires_at !== undefined ? formatBeijing(result.receipt.member_expires_at) : durationCopy}</dd></div>
                  {result.assignment && <div><dt>发放时间</dt><dd>{formatBeijing(result.assignment.created_at)}</dd></div>}
                </dl>
                <p>发放详情可在会员档案的「发放与到账记录」查看。</p>
              </section>
              <aside className={styles.preview} aria-label="站内通知回执">
                <h3><Bell size={17} aria-hidden="true" />站内通知回执</h3>
                <div className={styles.message}>
                  <strong>{result.notification?.title || (result.receipt.notification_id ? "已写入站内通知" : "通知状态待核对")}</strong>
                  {result.notification && <p>{result.notification.content}</p>}
                  {!result.notification && result.receipt.notification_id && <p>通知正文暂未能回读，会员可在通知中心查看。</p>}
                </div>
                {result.notification && <p>已写入会员的通知中心</p>}
              </aside>
            </div>
          ) : existingAssignment ? (
            <div data-testid="member-package-receipt" className="rounded-2xl border border-emerald-500/25 bg-emerald-500/8 p-6">
              <div className="flex items-center gap-2 text-lg font-black text-emerald-700"><BadgeCheck className="h-5 w-5" />会员套餐已开通</div>
              <p className="mt-2 text-sm text-[var(--secondary-foreground)]">该邀请码关系的新人套餐已经完成，不能从这里重复发放；需要升级时请到会员管理操作。</p>
              <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">套餐</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{existingAssignment.package_name}</dd></div>
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">有效期</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{formatBeijing(existingAssignment.member_expires_at)}</dd></div>
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">到账权益</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{Number(existingAssignment.credits || 0).toLocaleString()} 积分 · ¥{Number(existingAssignment.cash_amount || 0).toFixed(2)}</dd></div>
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">业务功能</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{existingAssignment.feature_navigation_keys.length} 项</dd></div>
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">智能体分类</dt><dd className="mt-1 font-bold text-[var(--foreground)]">{existingAssignment.agent_navigation_keys.length} 个</dd></div>
                <div className="rounded-xl bg-[var(--card)]/80 p-3"><dt className="text-xs text-[var(--muted-foreground)]">通知回执</dt><dd className="mt-1 truncate font-mono text-xs text-[var(--foreground)]">{existingAssignment.notification_id}</dd></div>
              </dl>
            </div>
          ) : loading ? (
            <div className="grid min-h-[160px] place-items-center text-sm text-[var(--muted-foreground)]"><span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />正在读取套餐和当前权限…</span></div>
          ) : !form ? (
            <button type="button" onClick={() => void load()} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm">重新读取套餐</button>
          ) : reviewing ? (
            <div className={styles.columns}>
              <section className={styles.summary} data-testid="member-package-review">
                <h3 ref={stageHeading} tabIndex={-1}>确认本次发放</h3>
                <dl>
                  <div><dt>收件人</dt><dd>{userName}{userAccount && userAccount !== userName ? <> · {userAccount}</> : null}</dd></div>
                  <div><dt>会员套餐</dt><dd>{form.name.trim()} · {exactTemplate ? `第 ${selectedTemplate?.version} 版` : "仅本次调整"}</dd></div>
                  <div><dt>会员等级</dt><dd>{form.membershipStatus === "trial" ? "体验包" : vipTemplate ? "超级 VIP" : "正式会员"}</dd></div>
                  <div><dt>有效期</dt><dd>{durationCopy}</dd></div>
                  <div><dt>到账额度</dt><dd>{amountCopy || "无赠送额度"}</dd></div>
                  <div><dt>业务功能</dt><dd>{features.filter(item => form.featureNavigationKeys.includes(item.key)).map(item => item.label).join("、") || "无"}</dd></div>
                  <div><dt>智能体分类</dt><dd>{agents.filter(item => form.agentNavigationKeys.includes(item.key)).map(item => item.label).join("、") || "无"}</dd></div>
                </dl>
                {(removedFeatures.length > 0 || removedAgents.length > 0) && <p className={styles.warning}>此次发放会关闭原有访问权限 {([...removedFeatures, ...removedAgents]).map(item => item.label).join("、")}。</p>}
                <p>确认后权益立即生效并发送站内通知。</p>
              </section>
              {notificationPreview()}
            </div>
          ) : (
            <div className={styles.columns}>
              <div className="min-w-0 space-y-5">
                <p data-testid="member-package-activation-rules" className={styles.rules}>{recordId
                  ? "发放给受邀新人，礼包内容取自当前注册发放模板。"
                  : templateOnly ? "按所选套餐开通，权益与赠送额度会一并到账。" : "体验包发放后进入试用，正式套餐发放后立即开通。"}</p>
                <section>
                  <div className="flex items-end justify-between gap-3">
                    <div><h3 className="font-black text-[var(--foreground)]">{recordId ? "新人体验包" : "选择套餐"}</h3>{!templateOnly && <p className="mt-1 text-xs text-[var(--muted-foreground)]">选择模板后可调整本次开通内容。</p>}</div>
                    {!exactTemplate && <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-600">当前为自定义配置</span>}
                  </div>
                  {requiresSavedVip && <p className={styles.warning}>发放超级 VIP 须使用已保存的套餐版本。请先保存套餐新版，或恢复当前版本后继续。</p>}
                  <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
                    {templates.map((template) => {
                      const selected = template.key === selectedKey;
                      return (
                        <button key={`${template.key}:${template.version}`} type="button" onClick={() => chooseTemplate(template)} aria-pressed={selected} className={`rounded-2xl border p-4 text-left transition ${selected ? "border-violet-500 bg-violet-500/8 ring-2 ring-violet-500/10" : "border-[var(--border)] bg-[var(--background)]/30 hover:border-violet-500/40"}`}>
                          <div className="flex items-center justify-between gap-2"><strong className="text-sm text-[var(--foreground)]">{template.name}</strong>{selected && <Check className="h-4 w-4 text-violet-600" />}</div>
                          <p className="mt-2 line-clamp-2 min-h-10 text-xs leading-5 text-[var(--muted-foreground)]">{template.description}</p>
                          <p className="mt-3 text-xs font-semibold text-violet-600">{template.membershipStatus === "trial" ? `${template.durationDays} 天试用` : template.durationDays > 0 ? `${template.durationDays} 天有效` : "长期有效"} · {template.credits.toLocaleString()} 积分</p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {!templateOnly && <>
                <section className="rounded-2xl border border-[var(--border)] bg-[var(--background)]/28 p-5">
                  <div className="flex items-center justify-between gap-3"><div><h3 className="font-black text-[var(--foreground)]">本次权益</h3><p className="mt-1 text-xs text-[var(--muted-foreground)]">积分可填 0；正式会员有效期填 0 表示长期。试用套餐必须填写天数。</p></div><PackageCheck className="h-5 w-5 text-[var(--primary)]" /></div>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <label className="col-span-2 text-xs font-semibold text-[var(--muted-foreground)]">套餐名称<input value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]" /></label>
                    <label className="text-xs font-semibold text-[var(--muted-foreground)]">会员等级<select value={form.membershipStatus} disabled={vipTemplate} onChange={(event) => setForm({ ...form, membershipStatus: event.target.value as "trial" | "active", durationDays: event.target.value === "trial" && Number(form.durationDays) <= 0 ? "7" : form.durationDays })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]">{recipientLevel === 0 && !vipTemplate && <option value="trial">体验包</option>}<option value="active">{vipTemplate ? "超级 VIP" : "正式会员"}</option></select></label>
                    <label className="text-xs font-semibold text-[var(--muted-foreground)]">有效天数<input type="number" min={0} max={36500} step={1} value={form.durationDays} onChange={(event) => setForm({ ...form, durationDays: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]" /></label>
                    <label className="text-xs font-semibold text-[var(--muted-foreground)]">赠送积分<input type="number" min={0} max={1_000_000_000} step="0.01" value={form.credits} onChange={(event) => setForm({ ...form, credits: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]" /></label>
                    <label className="text-xs font-semibold text-[var(--muted-foreground)]">赠送现金（元）<input type="number" min={0} max={100_000_000} step="0.01" value={form.cashAmount} onChange={(event) => setForm({ ...form, cashAmount: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]" /></label>
                    <label className="col-span-full text-xs font-semibold text-[var(--muted-foreground)]">套餐说明<input value={form.description} maxLength={1000} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)]" /></label>
                  </div>
                </section>

                <section className="rounded-2xl border border-[var(--border)] bg-[var(--background)]/28 p-5">
                  <div className="flex items-start justify-between gap-4"><div><h3 className="font-black text-[var(--foreground)]">会员使用范围</h3><p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">按本次勾选的功能与分类覆盖该会员的访问范围。</p></div><ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" /></div>
                  <p className="mt-4 text-xs font-bold text-[var(--secondary-foreground)]">业务功能（{form.featureNavigationKeys.length}/{features.length}）</p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {features.map((option) => <button key={option.key} type="button" onClick={() => toggleKey("featureNavigationKeys", option.key)} aria-pressed={form.featureNavigationKeys.includes(option.key)} className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${form.featureNavigationKeys.includes(option.key) ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700" : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-emerald-500/30"}`}><span className="font-bold">{option.label}</span></button>)}
                  </div>
                  <p className="mt-4 text-xs font-bold text-[var(--secondary-foreground)]">智能体分类（{form.agentNavigationKeys.length}/{agents.length}）</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {agents.filter(option => option.available !== false || form.agentNavigationKeys.includes(option.key)).map((option) => <button key={option.key} type="button" onClick={() => toggleKey("agentNavigationKeys", option.key)} aria-pressed={form.agentNavigationKeys.includes(option.key)} className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${form.agentNavigationKeys.includes(option.key) ? "border-violet-500/35 bg-violet-500/10 text-violet-700" : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-violet-500/30"}`}>{option.label}{option.available === false ? "（已下架）" : ""}</button>)}
                  </div>
                </section>

                </>}
                {permission?.integrityValid !== true && <p role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/8 p-3 text-sm font-semibold text-rose-600">当前学员的权限快照不可验证，已阻止开通，避免产生半套权限。</p>}
                {!valid && permission?.integrityValid === true && <p role="alert" className="text-xs font-semibold text-rose-600">请检查套餐名称、有效天数和赠送额度。</p>}
              </div>
              {notificationPreview(true)}
            </div>
          )}
          {error && <p role="alert" className="mt-4 rounded-xl border border-rose-500/25 bg-rose-500/8 p-3 text-sm font-semibold text-rose-600">{error}</p>}
        </div>

        <footer className={styles.footer}>
          {!result && !existingAssignment && !reviewing && form && !initialTemplate && !templateOnly && <button type="button" onClick={() => void saveTemplateVersion()} disabled={!selectedTemplate || !valid || Boolean(busy)} className={styles.secondary}><Save size={15} />{busy === "template" ? "保存模板中…" : "保存为模板新版"}</button>}
          <div className={styles.footerActions}>
            {result || existingAssignment
              ? <button type="button" onClick={requestClose} disabled={Boolean(busy)} className={styles.primary}>完成</button>
              : <>
                <button type="button" onClick={() => {
                  if (!reviewing || uncertain) requestClose();
                  else { setReviewing(false); setError(""); }
                }} disabled={Boolean(busy)} className={styles.secondary}>{reviewing && !uncertain ? "返回修改" : "取消"}</button>
                {form && (reviewing
                  ? <button data-testid="member-package-assign" type="button" onClick={() => void assignPackage()} disabled={Boolean(busy)} className={styles.primary}>{busy === "assign" ? "正在核对结果…" : uncertain ? "核对发放结果" : "确认发放并通知"}</button>
                  : <button data-testid="member-package-review-button" type="button" onClick={() => { setReviewing(true); setError(""); }} disabled={loading || !valid || requiresSavedVip || Boolean(busy)} className={styles.primary}><Gift size={16} />核对发放</button>)}
              </>}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

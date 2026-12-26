"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";

const inputCls = "w-full px-3 py-2.5 bg-[var(--card)] border border-[var(--border)] rounded-xl text-sm text-[var(--foreground)] outline-none focus:border-[var(--primary)] transition-colors placeholder-[var(--muted-foreground)]";
const labelCls = "block text-sm text-[var(--secondary-foreground)] mb-1.5";
const cardCls = "bg-[var(--card)] rounded-lg p-4 border border-[var(--border)]";
const btnPrimary = "px-4 py-2.5 bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] rounded-xl text-sm font-semibold hover:bg-[var(--accent)] hover:border-[var(--primary)]/30 transition-colors";

export function PaymentConfigAdminTab({
  token,
  sensitiveUnlocked,
  hasBillingViewPermission,
  canViewBilling,
  onOpenReconciliation,
  onRequestUnlock,
  onUnsavedConfigChange,
}: {
  token: string | null;
  sensitiveUnlocked: boolean;
  hasBillingViewPermission: boolean;
  canViewBilling: boolean;
  onOpenReconciliation?: (order?: string) => void;
  onRequestUnlock: () => void;
  onUnsavedConfigChange: (dirty: boolean) => void;
}) {
  const [activeSection, setActiveSection] = useState<"orders" | "methods" | "channels">("orders");
  const section = !hasBillingViewPermission && activeSection === "orders" ? "channels" : activeSection;
  // 支付方式状态
  const [methods, setMethods] = useState<Array<{
    id: string; name: string; code: string; icon: string; provider: string;
    is_active: boolean; sort_order: number;
    created_at: string; updated_at: string;
  }>>([]);
  const [methodStats, setMethodStats] = useState<Record<string, { total: number; success: number; totalAmount: number }>>({});
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [showMethodForm, setShowMethodForm] = useState(false);
  const [editingMethod, setEditingMethod] = useState<typeof methods[0] | null>(null);
  const [methodForm, setMethodForm] = useState({ name: "", code: "", icon: "wallet", provider: "xunhupay", is_active: true, sort_order: 0 });
  const [methodSaving, setMethodSaving] = useState(false);
  const savingMethod = useRef<symbol | null>(null);
  const [methodReadFailed, setMethodReadFailed] = useState(false);
  const [methodUncertain, setMethodUncertain] = useState(false);
  const [methodDirty, setMethodDirty] = useState(false);
  const [methodNotice, setMethodNotice] = useState<{error: boolean; text: string} | null>(null);
  const methodLocked = methodsLoading || methodSaving || methodReadFailed || methodUncertain;

  // 订单状态
  const orderRead = useRef(0);
  const methodRead = useRef(0);
  const configRead = useRef(0);
  const savingChannel = useRef<symbol | null>(null);
  const [orderError, setOrderError] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [summaryScope, setSummaryScope] = useState("");
  const [orders, setOrders] = useState<Array<{
    id: string; user_id: string; trade_order_id: string; type: string;
    amount: number; credits_amount: number | null; status: string;
    payment_method: string; platform_order_id: string | null;
    payment_url: string | null; expire_at: string | null;
    paid_at: string | null; created_at: string;
    settlementStatus?: string; settlementIssues?: string[];
    memberName?: string | null; memberAccount?: string | null; memberLookupFailed?: boolean;
  }>>([]);
  const [orderSummary, setOrderSummary] = useState<{
    totalOrders: number; totalAmount: number; successAmount: number;
    successCount: number; pendingCount: number;
    byPayType: Record<string, { count: number; amount: number }>;
  }>({ totalOrders: 0, totalAmount: 0, successAmount: 0, successCount: 0, pendingCount: 0, byPayType: {} });
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [orderPage, setOrderPage] = useState(1);
  const [orderTotal, setOrderTotal] = useState(0);
  const [orderStatusFilter, setOrderStatusFilter] = useState("");

  // 迅虎配置
  const [xunhuConfig, setXunhuConfig] = useState({
    xunhu_appid: "", xunhu_secret: "", xunhu_gateway: "",
    xunhu_gateway_backup: "", xunhu_wap_url: "",
    xunhu_refund_gateway: "", xunhu_refund_gateway_backup: "",
    xunhu_secret_configured: false,
  });
  // 易支付配置
  const [epayConfig, setEpayConfig] = useState({
    epay_pid: "", epay_key: "", epay_gateway: "",
    epay_key_configured: false,
  });
  const [configSaving, setConfigSaving] = useState(false);
  const [configLoading, setConfigLoading] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configError, setConfigError] = useState("");
  const [configDirty, setConfigDirty] = useState({ xunhu: false, epay: false });
  const unsavedConfig = sensitiveUnlocked && (configDirty.xunhu || configDirty.epay || methodDirty || methodSaving);
  useEffect(() => { onUnsavedConfigChange(unsavedConfig); }, [onUnsavedConfigChange, unsavedConfig]);
  useEffect(() => () => onUnsavedConfigChange(false), [onUnsavedConfigChange]);

  const loadMethods = useCallback(async () => {
    const read = ++methodRead.current;
    if (!token || !sensitiveUnlocked) {
      savingMethod.current = null;
      setMethodDirty(false);
      setMethodSaving(false);
      setMethodUncertain(false);
      setMethodNotice(null);
      setMethodReadFailed(false);
      setMethods([]);
      setMethodStats({});
      setShowMethodForm(false);
      setEditingMethod(null);
      setMethodsLoading(false);
      return;
    }
    try {
      setMethodsLoading(true);
      const res = await fetch("/api/admin/payment-methods", {
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (read !== methodRead.current) return;
      if (!Array.isArray(data.methods) || data.methods.some((m: typeof methods[number]) =>
        !m?.id || typeof m.is_active !== "boolean")) throw new Error();
      setMethods(data.methods);
      setMethodStats(data.stats || {});
      setMethodReadFailed(false);
      return data.methods as typeof methods;
    } catch {
      if (read === methodRead.current) {
        setMethodReadFailed(true);
        setMethods([]);
        setMethodStats({});
      }
    } finally {
      if (read === methodRead.current) setMethodsLoading(false);
    }
  }, [sensitiveUnlocked, token]);

  const loadOrders = useCallback(async (page = 1, status = "") => {
    const read = ++orderRead.current;
    if (!token || !canViewBilling) {
      setOrdersLoading(false);
      return;
    }
    try {
      setOrdersLoading(true);
      setOrderError("");
      let url = `/api/admin/payment-orders?page=${page}&pageSize=20`;
      if (status) url += `&status=${status}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("订单读取失败");
      {
        const data = await res.json();
        if (read !== orderRead.current) return;
        setSummaryScope(data.summaryStatus === "server_aggregate" ? "全部筛选结果" : "当前页");
        setOrders(data.orders || []);
        setOrderTotal(data.total || 0);
        setOrderPage(page);
        setOrderSummary(data.summary || { totalOrders: 0, totalAmount: 0, successAmount: 0, successCount: 0, pendingCount: 0, byPayType: {} });
      }
    } catch (err) {
      if (read !== orderRead.current) return;
      setOrderError("暂时无法读取订单，请重新查询。");
      setOrders([]);
      setSummaryScope("");
    } finally {
      if (read === orderRead.current) setOrdersLoading(false);
    }
  }, [token, canViewBilling]);

  // 加载支付渠道配置
  const loadPaymentConfig = useCallback(async (scope?: "xunhu" | "epay", expected?: Record<string, string>) => {
    const read = ++configRead.current;
    if (!token || !sensitiveUnlocked) {
      setConfigLoading(false);
      savingChannel.current = null;
      setConfigSaving(false);
      setConfigLoaded(false);
      setConfigError("");
      setConfigDirty({ xunhu: false, epay: false });
      setXunhuConfig({
        xunhu_appid: "", xunhu_secret: "", xunhu_gateway: "",
        xunhu_gateway_backup: "", xunhu_wap_url: "",
        xunhu_refund_gateway: "", xunhu_refund_gateway_backup: "",
        xunhu_secret_configured: false,
      });
      setEpayConfig({
        epay_pid: "", epay_key: "", epay_gateway: "",
        epay_key_configured: false,
      });
      return;
    }
    setConfigLoading(true);
    setConfigError("");
    try {
      const res = await fetch("/api/admin/payment-config", {
        signal: AbortSignal.timeout(20_000),
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (read !== configRead.current) return;
      if (!res.ok) {
        throw new Error(data.error || "支付密钥配置读取失败");
      }
      if (!data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
        throw new Error("支付配置返回不完整，请重新读取。");
      }
      if (expected && Object.entries(expected).some(([key, value]) =>
        key === "xunhu_secret" || key === "epay_key"
          ? Boolean(value.trim()) && data.settings[key + "_configured"] !== true
          : data.settings[key] !== value.trim())) {
        throw new Error("渠道配置与本次提交不一致，请重新读取并核对。");
      }
      if (scope !== "epay") setXunhuConfig({
        xunhu_appid: data.settings?.xunhu_appid || "",
        xunhu_secret: "",
        xunhu_gateway: data.settings?.xunhu_gateway || "",
        xunhu_gateway_backup: data.settings?.xunhu_gateway_backup || "",
        xunhu_wap_url: data.settings?.xunhu_wap_url || "",
        xunhu_refund_gateway: data.settings?.xunhu_refund_gateway || "",
        xunhu_refund_gateway_backup: data.settings?.xunhu_refund_gateway_backup || "",
        xunhu_secret_configured: data.settings?.xunhu_secret_configured === true,
      });
      if (scope !== "xunhu") setEpayConfig({
        epay_pid: data.settings?.epay_pid || "",
        epay_key: "",
        epay_gateway: data.settings?.epay_gateway || "",
        epay_key_configured: data.settings?.epay_key_configured === true,
      });
      setConfigDirty((current) => scope ? { ...current, [scope]: false } : { xunhu: false, epay: false });
      setConfigLoaded(true);
      return true;
    } catch (err) {
      if (read !== configRead.current) return;
      setConfigLoaded(false);
      setConfigError(scope ? "支付配置已提交，未能确认当前配置，请重新读取后核对。"
        : err instanceof Error ? err.message : "支付密钥配置读取失败");
    } finally {
      if (read === configRead.current) setConfigLoading(false);
    }
  }, [sensitiveUnlocked, token]);

  useEffect(() => {
    setOrders([]);
    setOrderPage(1);
    setOrderTotal(0);
    setOrderStatusFilter("");
    setSummaryScope("");
    setOrderError("");
    setOrderSummary({ totalOrders: 0, totalAmount: 0, successAmount: 0, successCount: 0, pendingCount: 0, byPayType: {} });
    void loadOrders();
    return () => { orderRead.current += 1; };
  }, [loadOrders]);

  useEffect(() => {
    void loadMethods();
    return () => { methodRead.current += 1; savingMethod.current = null; };
  }, [loadMethods]);

  useEffect(() => {
    void loadPaymentConfig();
    return () => { configRead.current += 1; };
  }, [loadPaymentConfig]);

  // 保存支付方式
  const savePaymentMethod = async (toggle?: typeof methods[number]) => {
    if (!token || !sensitiveUnlocked) { onRequestUnlock(); return; }
    if (savingMethod.current || methodsLoading || methodReadFailed || methodUncertain) return;
    const id = toggle?.id ?? editingMethod?.id;
    if (toggle?.is_active && !window.confirm("停用「" + toggle.name + "」后，会员将无法再用它创建新订单。确认停用？")) return;
    const expected = toggle ? { is_active: !toggle.is_active } : {
      ...methodForm, name: methodForm.name.trim(), code: methodForm.code.trim().toLowerCase(),
      provider: methodForm.provider.trim().toLowerCase(), icon: methodForm.icon.trim(),
    };
    const attempt = Symbol();
    savingMethod.current = attempt;
    setMethodSaving(true);
    setMethodNotice(null);
    try {
      const disable = toggle?.is_active === true;
      const res = await fetch("/api/admin/payment-methods" + (disable ? "?id=" + encodeURIComponent(toggle.id) : ""), {
        method: disable ? "DELETE" : id ? "PUT" : "POST", signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: disable ? undefined : JSON.stringify({ id, ...expected }),
      });
      const data = await res.json();
      if (savingMethod.current !== attempt) return;
      if (!res.ok && res.status >= 400 && res.status < 500 && res.status !== 408) {
        setMethodNotice({ error: true, text: data.error || "支付方式未保存，请检查输入和管理权限。" });
        return;
      }
      if (!res.ok || !data.method?.id || (id && data.method.id !== id) || (disable && data.hardDeletePerformed !== false)) throw new Error();
      const latest = await loadMethods();
      if (savingMethod.current !== attempt) return;
      const saved = latest?.find(m => m.id === data.method.id);
      if (!saved || Object.entries(expected).some(([key, value]) => saved[key as keyof typeof saved] !== value)) throw new Error();
      if (!toggle) {
        setShowMethodForm(false);
        setEditingMethod(null);
        setMethodDirty(false);
      }
      const audited = data.auditStatus === "complete";
      setMethodNotice({ error: !audited, text: saved.name + "已保存并核对，当前" + (saved.is_active ? "启用。" : "停用。")
        + (audited ? "" : "操作审计回执不完整，请核查，无需再次提交。") });
    } catch {
      if (savingMethod.current !== attempt) return;
      setMethodUncertain(true);
      setMethodNotice({ error: true, text: "未能核实保存结果。请重新读取支付方式，核对当前配置后再操作。" });
    } finally {
      if (savingMethod.current === attempt) { savingMethod.current = null; setMethodSaving(false); }
    }
  };

  // 编辑支付方式
  const handleEditMethod = (method: typeof methods[0]) => {
    if (!sensitiveUnlocked) {
      onRequestUnlock();
      return;
    }
    setEditingMethod(method);
    setMethodForm({
      name: method.name,
      code: method.code,
      icon: method.icon || "wallet",
      provider: method.provider || "xunhupay",
      is_active: method.is_active,
      sort_order: method.sort_order || 0,
    });
    setShowMethodForm(true);
  };

  // 保存支付渠道配置
  const handleSavePaymentConfig = async (configType: "xunhu" | "epay") => {
    if (!token) return;
    if (!sensitiveUnlocked) {
      setConfigError("请先验证管理员密码，再修改支付密钥配置");
      onRequestUnlock();
      return;
    }
    if (!configLoaded || configLoading) {
      setConfigError("支付配置尚未成功读取，请重新读取后再保存");
      return;
    }
    if (savingChannel.current) return;
    const flight = Symbol(configType);
    savingChannel.current = flight;
    const read = configRead.current;
    setConfigSaving(true);
    setConfigError("");
    try {
      const body: Record<string, string> = configType === "xunhu"
        ? {
            xunhu_appid: xunhuConfig.xunhu_appid,
            xunhu_secret: xunhuConfig.xunhu_secret,
            xunhu_gateway: xunhuConfig.xunhu_gateway,
            xunhu_gateway_backup: xunhuConfig.xunhu_gateway_backup,
            xunhu_wap_url: xunhuConfig.xunhu_wap_url,
            xunhu_refund_gateway: xunhuConfig.xunhu_refund_gateway,
            xunhu_refund_gateway_backup: xunhuConfig.xunhu_refund_gateway_backup,
          }
        : {
            epay_pid: epayConfig.epay_pid,
            epay_key: epayConfig.epay_key,
            epay_gateway: epayConfig.epay_gateway,
          };
      const res = await fetch("/api/admin/payment-config", {
        method: "POST", signal: AbortSignal.timeout(20_000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": `payment-config-${configType}-${crypto.randomUUID()}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (read !== configRead.current) return;
      if (!res.ok) {
        if (res.status === 428 || data.code === "ADMIN_STEP_UP_REQUIRED") onRequestUnlock();
        if (res.status >= 500) setConfigLoaded(false);
        setConfigError(data.error || "支付配置未能确认，请重新读取后核对。");
        return;
      }
      const verified = new Set(Array.isArray(data.verifiedKeys) ? data.verifiedKeys : []);
      const required = Object.keys(body).filter(key =>
        (key !== "xunhu_secret" && key !== "epay_key") || body[key].trim());
      if (data.success !== true || data.verification !== "database-readback" || required.some(key => !verified.has(key))) {
        setConfigLoaded(false);
        setConfigError("未收到完整的支付配置保存回执，请重新读取并核对，勿重复提交。");
        return;
      }
      if (await loadPaymentConfig(configType, body) && savingChannel.current === flight) {
        alert(data.warning || (configType === "xunhu" ? "迅虎支付配置已保存并核对" : "易支付配置已保存并核对"));
      }
    } catch {
      if (savingChannel.current === flight && read === configRead.current) {
        setConfigLoaded(false);
        setConfigError("未能确认支付配置保存结果，请重新读取并核对，勿重复提交。");
      }
    } finally {
      if (savingChannel.current === flight) {
        savingChannel.current = null;
        setConfigSaving(false);
      }
    }
  };

  // 支付图标映射
  const getPayMethodLabel = (paymentMethod: string) => {
    const pm = paymentMethod?.toLowerCase() || "";
    if (pm === "wechat" || pm === "wxpay") return "微信支付";
    if (pm === "alipay" || pm === "alipay_epay") return "支付宝";
    if (pm === "qqpay") return "QQ钱包";
    return paymentMethod;
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "paid": return <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 rounded text-xs">已支付</span>;
      case "pending": return <span className="px-2 py-0.5 bg-amber-50 text-amber-800 rounded text-xs">待支付</span>;
      case "failed": return <span className="px-2 py-0.5 bg-red-50 text-red-700 rounded text-xs">失败</span>;
      case "refunded": return <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">已退款</span>;
      case "expired": return <span className="px-2 py-0.5 bg-gray-100 text-gray-700 rounded text-xs">已过期</span>;
      default: return <span className="px-2 py-0.5 bg-gray-100 text-gray-700 rounded text-xs">{status}</span>;
    }
  };

  return (
    <div className="space-y-6" data-testid="payment-system-control-plane">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-semibold">支付系统</h2><p className="mt-1 text-sm text-[var(--muted-foreground)]">维护商户渠道、会员支付方式与订单记录。</p></div>
        {canViewBilling && <div className="flex flex-wrap items-center gap-2">
          {onOpenReconciliation && <button type="button" className={btnPrimary} onClick={() => onOpenReconciliation()}>支付对账与退款</button>}
        </div>}
      </header>
      <nav aria-label="支付系统栏目" className="flex flex-wrap gap-5 border-b">
        {([["orders", "支付订单"], ["methods", "支付方式"], ["channels", "商户渠道"]] as const)
          .filter(([key]) => key !== "orders" || hasBillingViewPermission)
          .map(([key, label]) => <button key={key} type="button" aria-current={section === key ? "page" : undefined}
            onClick={() => setActiveSection(key)} className={`border-b-2 pb-2 text-sm ${section === key ? "border-[var(--primary)] font-semibold text-[var(--primary)]" : "border-transparent text-[var(--muted-foreground)]"}`}>{label}</button>)}
      </nav>
      {section === "channels" && <>
      <section className="rounded-lg border border-[#d0d5dd] bg-white p-4" data-testid="payment-key-status">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold">商户凭据</h3>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">查看各渠道的密钥配置状态，或更新商户凭据。</p>
          </div>
          <div className={`rounded-full px-3 py-1.5 text-xs font-bold ${sensitiveUnlocked ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
            {sensitiveUnlocked ? "密钥配置已临时解锁" : "密钥配置已锁定"}
          </div>
        </div>

        {!sensitiveUnlocked && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="payment-key-step-up-required">
            <div>
              <p className="text-sm font-bold text-amber-900">支付配置没有丢失，需要先验证管理员密码</p>
              <p className="mt-1 text-xs leading-5 text-amber-800">验证后读取商户号、网关地址和密钥配置状态；原密钥始终只保存在服务端。</p>
            </div>
            <button type="button" onClick={onRequestUnlock} className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-bold text-white hover:bg-amber-800">验证密码并读取</button>
          </div>
        )}

        {unsavedConfig && <p className="mt-3 text-sm text-[var(--muted-foreground)]" role="status">商户渠道有未保存的修改。</p>}
        {sensitiveUnlocked && configLoading && (
          <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800">正在读取服务端支付配置…</div>
        )}
        {configError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" data-testid="payment-config-error">
            <span>{configError}</span>
            {sensitiveUnlocked && <button type="button" onClick={() => { if (!unsavedConfig || window.confirm("重新读取将放弃未保存的商户渠道修改，确定继续？")) void loadPaymentConfig(); }} disabled={configSaving || configLoading} className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-bold">重新读取</button>}
          </div>
        )}
        {sensitiveUnlocked && configLoaded && !configError && (
          <div className="mt-4 grid gap-3 md:grid-cols-2" data-testid="payment-config-ready">
            <p className="col-span-full text-sm text-[var(--muted-foreground)]" role="status">
              {methodsLoading ? "正在核对支付方式…" : methodReadFailed ? "无法核对启用状态，请在支付方式中重读。" :
                "已启用的支付方式 · 迅虎 " + methods.filter(m => m.provider === "xunhupay" && m.is_active).length
                  + " 个 · 易支付 " + methods.filter(m => m.provider === "epay" && m.is_active).length + " 个"}
              {methods.some(m => m.is_active && (m.provider === "xunhupay" ? !xunhuConfig.xunhu_secret_configured : m.provider === "epay" && !epayConfig.epay_key_configured))
                && "。有已启用渠道未在后台配置密钥，请核对服务端配置。"}
              <span className="block mt-1 text-xs">仅显示保存的配置和启用状态，未发起支付或回调测试。</span>
            </p>
            <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] px-4 py-3"><p className="text-xs text-[#667085]">迅虎支付</p><p className={`mt-1 text-sm font-bold ${xunhuConfig.xunhu_secret_configured ? "text-emerald-700" : "text-amber-700"}`}>{xunhuConfig.xunhu_secret_configured ? "商户密钥已配置" : "商户密钥未配置"}</p></div>
            <div className="rounded-xl border border-[#eaecf0] bg-[#f9fafb] px-4 py-3"><p className="text-xs text-[#667085]">易支付</p><p className={`mt-1 text-sm font-bold ${epayConfig.epay_key_configured ? "text-emerald-700" : "text-amber-700"}`}>{epayConfig.epay_key_configured ? "商户密钥已配置" : "商户密钥未配置"}</p></div>
          </div>
        )}
      </section>

      {/* 迅虎支付配置 */}
      <div className={cardCls}>
        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tabular-nums">迅虎支付（虎皮椒）配置</h3>
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${xunhuConfig.xunhu_secret_configured ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600"}`}>{sensitiveUnlocked ? (xunhuConfig.xunhu_secret_configured ? "密钥已配置" : "密钥未配置") : "解锁后读取状态"}</span>
          </div>
          <p className="text-xs text-[var(--muted-foreground)] mt-1">服务端下单、支付回调和退款共用该配置；保存后立即刷新服务端配置缓存。</p>
        </div>
        <fieldset className="grid grid-cols-1 md:grid-cols-2 gap-4" disabled={configSaving} onChange={() => setConfigDirty((current) => current.xunhu ? current : { ...current, xunhu: true })}>
          <div>
            <label className={labelCls}>App ID</label>
            <input className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_appid : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_appid: e.target.value }))} placeholder={sensitiveUnlocked ? "迅虎支付 App ID" : "验证管理员密码后读取"} disabled={!sensitiveUnlocked || configLoading} />
          </div>
          <div>
            <label className={labelCls}>App Secret</label>
            <input className={inputCls} type="password" value={sensitiveUnlocked ? xunhuConfig.xunhu_secret : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_secret: e.target.value }))} placeholder={!sensitiveUnlocked ? "验证管理员密码后编辑" : xunhuConfig.xunhu_secret_configured ? "已配置；留空保留原密钥" : "输入迅虎支付密钥"} disabled={!sensitiveUnlocked || configLoading} autoComplete="new-password" />
          </div>
          <div>
            <label className={labelCls}>正式网关</label>
            <input className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_gateway : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_gateway: e.target.value }))} placeholder="https://api.xunhupay.com/payment/do.html" disabled={!sensitiveUnlocked || configLoading} />
          </div>
          <div>
            <label className={labelCls}>备用网关</label>
            <input className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_gateway_backup : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_gateway_backup: e.target.value }))} placeholder="https://api.dpweixin.com/payment/do.html" disabled={!sensitiveUnlocked || configLoading} />
          </div>
          <div>
            <label className={labelCls} htmlFor="xunhu-payment-origin">支付通知与付款返回域名</label>
            <input id="xunhu-payment-origin" className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_wap_url : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_wap_url: e.target.value }))} placeholder="https://your-domain.com" disabled={!sensitiveUnlocked || configLoading} aria-describedby="xunhu-payment-origin-help" />
            <p id="xunhu-payment-origin-help" className="mt-1 text-xs text-[var(--muted-foreground)]">填写正式网站的 HTTPS 域名。保存后，新订单使用此域名接收付款通知并显示到账结果。</p>
          </div>
          <div>
            <label className={labelCls}>退款网关</label>
            <input className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_refund_gateway : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_refund_gateway: e.target.value }))} placeholder="https://api.xunhupay.com/payment/refund.html" disabled={!sensitiveUnlocked || configLoading} />
          </div>
          <div>
            <label className={labelCls}>备用退款网关</label>
            <input className={inputCls} value={sensitiveUnlocked ? xunhuConfig.xunhu_refund_gateway_backup : ""} onChange={e => setXunhuConfig(c => ({ ...c, xunhu_refund_gateway_backup: e.target.value }))} placeholder="可选，仅用于明确的人工灾备配置" disabled={!sensitiveUnlocked || configLoading} />
          </div>
        </fieldset>
        <button onClick={() => sensitiveUnlocked ? handleSavePaymentConfig("xunhu") : onRequestUnlock()} disabled={configSaving || configLoading || (sensitiveUnlocked && !configLoaded)} className={`${btnPrimary} mt-4 ${(configSaving || configLoading || (sensitiveUnlocked && !configLoaded)) ? 'opacity-50' : ''}`} data-testid="save-xunhu-payment-config">
          {!sensitiveUnlocked ? "验证密码后配置" : !configLoaded ? "读取配置后保存" : configSaving ? "保存中..." : "保存迅虎配置"}
        </button>
      </div>

      {/* 易支付(EPay)配置 */}
      <div className={cardCls}>
        <div className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-semibold tabular-nums">易支付（EPay）配置</h3>
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${epayConfig.epay_key_configured ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600"}`}>{sensitiveUnlocked ? (epayConfig.epay_key_configured ? "密钥已配置" : "密钥未配置") : "解锁后读取状态"}</span>
          </div>
          <p className="text-xs text-[var(--muted-foreground)] mt-1">支持微信、支付宝和 QQ 钱包等支付方式；服务端签名和回调验签只读取已保存的密钥。</p>
        </div>
        <fieldset className="grid grid-cols-1 md:grid-cols-2 gap-4" disabled={configSaving} onChange={() => setConfigDirty((current) => current.epay ? current : { ...current, epay: true })}>
          <div>
            <label className={labelCls}>商户PID</label>
            <input className={inputCls} value={sensitiveUnlocked ? epayConfig.epay_pid : ""} onChange={e => setEpayConfig(c => ({ ...c, epay_pid: e.target.value }))} placeholder={sensitiveUnlocked ? "易支付商户 ID" : "验证管理员密码后读取"} disabled={!sensitiveUnlocked || configLoading} />
          </div>
          <div>
            <label className={labelCls}>商户密钥(Key)</label>
            <input className={inputCls} type="password" value={sensitiveUnlocked ? epayConfig.epay_key : ""} onChange={e => setEpayConfig(c => ({ ...c, epay_key: e.target.value }))} placeholder={!sensitiveUnlocked ? "验证管理员密码后编辑" : epayConfig.epay_key_configured ? "已配置；留空保留原密钥" : "输入易支付商户密钥"} disabled={!sensitiveUnlocked || configLoading} autoComplete="new-password" />
          </div>
          <div>
            <label className={labelCls}>网关地址</label>
            <input className={inputCls} value={sensitiveUnlocked ? epayConfig.epay_gateway : ""} onChange={e => setEpayConfig(c => ({ ...c, epay_gateway: e.target.value }))} placeholder="如：https://pay.example.com" disabled={!sensitiveUnlocked || configLoading} />
          </div>
        </fieldset>
        <button onClick={() => sensitiveUnlocked ? handleSavePaymentConfig("epay") : onRequestUnlock()} disabled={configSaving || configLoading || (sensitiveUnlocked && !configLoaded)} className={`${btnPrimary} mt-4 ${(configSaving || configLoading || (sensitiveUnlocked && !configLoaded)) ? 'opacity-50' : ''}`} data-testid="save-epay-payment-config">
          {!sensitiveUnlocked ? "验证密码后配置" : !configLoaded ? "读取配置后保存" : configSaving ? "保存中..." : "保存易支付配置"}
        </button>
      </div>

      </>}
      {/* 支付方式管理 */}
      {section === "methods" && <div className={cardCls}>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold tabular-nums">支付方式管理</h3>
            <p className="text-xs text-[var(--muted-foreground)] mt-1">点击状态可启用或停用支付方式，停用后保留原订单。</p>
          </div>
          <button
            onClick={() => {
              if (!sensitiveUnlocked) {
                onRequestUnlock();
                return;
              }
              if (methodDirty && !window.confirm("放弃支付方式的未保存修改？")) return;
              setMethodDirty(false);
              setEditingMethod(null);
              setMethodForm({ name: "", code: "", icon: "wallet", provider: "xunhupay", is_active: true, sort_order: 0 });
              setShowMethodForm(!showMethodForm);
            }}
            disabled={sensitiveUnlocked && (methodSaving || (!showMethodForm && methodLocked))}
            className={btnPrimary}
          >
            {!sensitiveUnlocked ? "解锁后管理" : showMethodForm ? "收起" : "添加支付方式"}
          </button>
        </div>

        {sensitiveUnlocked && methodNotice && <p role={methodNotice.error ? "alert" : "status"} className={methodNotice.error ? "mb-3 text-sm text-amber-800" : "mb-3 text-sm text-emerald-800"}>{methodNotice.text}</p>}
        {sensitiveUnlocked && (methodReadFailed || methodUncertain) && <div className="mb-3 flex items-center gap-3 text-sm" role="alert">
          {methodReadFailed && "支付方式暂时无法读取。"}
          <button className={btnPrimary} disabled={methodsLoading || methodSaving} onClick={async () => {
            if (await loadMethods()) {
              setMethodUncertain(false);
              setMethodNotice({ error: false, text: "已读取当前支付方式。请与表单逐项比对，避免重复提交。" });
            }
          }}>重新读取支付方式</button>
        </div>}
        {/* 新增/编辑表单 */}
        {sensitiveUnlocked && showMethodForm && (
          <fieldset disabled={methodSaving} onChange={() => setMethodDirty(true)} className="p-4 bg-[var(--border)]/20 rounded-xl mb-6 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>名称 *</label>
                <input className={inputCls} value={methodForm.name} onChange={e => setMethodForm(f => ({ ...f, name: e.target.value }))} placeholder="如：微信支付" />
              </div>
              <div>
                <label className={labelCls}>编码 *</label>
                <input className={inputCls} value={methodForm.code} onChange={e => setMethodForm(f => ({ ...f, code: e.target.value }))} placeholder="如：wechat" disabled={!!editingMethod} />
              </div>
              <div>
                <label className={labelCls}>图标</label>
                <select className={inputCls} value={methodForm.icon} onChange={e => setMethodForm(f => ({ ...f, icon: e.target.value }))}>
                  <option value="wechat">微信</option>
                  <option value="alipay">支付宝</option>
                  <option value="qqpay">QQ钱包</option>
                  <option value="wallet">钱包</option>
                  <option value="credit_card">信用卡</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>支付提供商</label>
                <select className={inputCls} value={methodForm.provider} onChange={e => setMethodForm(f => ({ ...f, provider: e.target.value }))}>
                  <option value="xunhupay">迅虎支付(虎皮椒)</option>
                  <option value="epay">易支付(EPay)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>排序</label>
                <input className={inputCls} type="number" min={0} value={methodForm.sort_order} onChange={e => setMethodForm(f => ({ ...f, sort_order: parseInt(e.target.value) || 0 }))} />
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={methodForm.is_active} onChange={e => setMethodForm(f => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4 rounded border-[var(--border)]" />
                  <span className="text-sm text-[var(--secondary-foreground)]">启用</span>
                </label>
              </div>
            </div>
            <button onClick={() => void savePaymentMethod()} disabled={methodLocked || !methodForm.name.trim() || !methodForm.code.trim()} className={`${btnPrimary} ${methodSaving ? 'opacity-50' : ''}`}>
              {methodSaving ? '保存中...' : editingMethod ? '更新' : '添加'}
            </button>
          </fieldset>
        )}

        {/* 支付方式列表 */}
        {!sensitiveUnlocked ? (
          <div data-testid="payment-methods-step-up-required" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-5 text-center">
            <p className="text-sm font-semibold text-amber-900">支付方式配置已锁定</p>
            <p className="mt-1 text-xs leading-5 text-amber-700">验证管理员密码后才会读取支付方式与订单统计，锁定状态不会预取受保护配置。</p>
            <button type="button" onClick={onRequestUnlock} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100">
              验证密码后读取
            </button>
          </div>
        ) : methodsLoading ? (
          <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">加载中...</div>
        ) : methodReadFailed ? null : methods.length === 0 ? (
          <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无支付方式，请添加</div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--border)]/30">
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">支付方式</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">编码</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">提供商</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">订单/成功</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">标记已支付金额</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">状态</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">排序</th>
                  <th className="py-2.5 px-3 text-left text-[var(--muted-foreground)] font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {methods.map(m => (
                  <tr key={m.id} className="border-b border-[var(--border)]/50 hover:bg-[var(--border)]/10">
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        {m.icon === "wechat" && (
                          <svg viewBox="0 0 24 24" className="w-5 h-5 text-green-500 fill-current">
                            <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05a6.158 6.158 0 0 1-.235-1.676c0-3.793 3.527-6.87 7.879-6.87.243 0 .482.012.718.031C17.084 4.635 13.227 2.188 8.691 2.188zm-2.87 4.401a.994.994 0 1 1 0 1.988.994.994 0 0 1 0-1.988zm5.742 0a.994.994 0 1 1 0 1.988.994.994 0 0 1 0-1.988zM16.88 9.188c-3.868 0-7.005 2.666-7.005 5.953 0 3.286 3.137 5.952 7.005 5.952.78 0 1.54-.113 2.27-.316a.717.717 0 0 1 .586.078l1.478.869a.264.264 0 0 0 .137.044c.131 0 .24-.108.24-.24 0-.059-.023-.117-.039-.174l-.305-1.147a.488.488 0 0 1 .175-.546C23.016 18.553 24 16.932 24 15.14c0-3.287-3.137-5.953-7.12-5.953zm-2.79 3.338a.823.823 0 1 1 0 1.646.823.823 0 0 1 0-1.646zm5.58 0a.823.823 0 1 1 0 1.646.823.823 0 0 1 0-1.646z"/>
                          </svg>
                        )}
                        {m.icon === "alipay" && (
                          <svg viewBox="0 0 24 24" className="w-5 h-5 text-blue-500 fill-current">
                            <path d="M21.422 15.358c-1.585-.697-3.455-1.428-3.455-1.428s1.265-2.398 1.576-4.236H13.88V8.013h6.27V6.87h-6.27V3.5h-2.19s-.062.015-.062.073V6.87H5.46v1.143h6.168v1.681H7.16v1.084h9.223c-.244 1.187-.913 2.754-.913 2.754s-3.166-1.143-5.232-1.143c-3.166 0-4.89 1.681-4.89 3.362 0 2.108 1.944 3.627 5.03 3.627 2.559 0 4.677-1.252 6.229-3.088 2.3 1.143 6.412 2.754 6.412 2.754V24H2.4A2.4 2.4 0 0 1 0 21.6V2.4A2.4 2.4 0 0 1 2.4 0h19.2A2.4 2.4 0 0 1 24 2.4v19.2a2.4 2.4 0 0 1-.634 1.602c-.008.008-1.944-2.376-1.944-2.376v-5.468zM8.972 17.943c-2.743 0-3.965-1.18-3.965-2.643 0-1.464 1.467-2.602 3.728-2.602 1.952 0 3.905.72 3.905.72-1.22 2.522-2.258 4.525-3.668 4.525z"/>
                          </svg>
                        )}
                        {m.icon === "qqpay" && (
                          <svg viewBox="0 0 24 24" className="w-5 h-5 text-sky-400 fill-current">
                            <circle cx="12" cy="12" r="10"/>
                            <text x="12" y="16" textAnchor="middle" fontSize="10" fill="white" fontWeight="bold">Q</text>
                          </svg>
                        )}
                        {m.icon !== "wechat" && m.icon !== "alipay" && m.icon !== "qqpay" && (
                          <svg className="w-5 h-5 text-[var(--muted-foreground)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>
                          </svg>
                        )}
                        <span className="font-medium text-[var(--foreground)]">{m.name}</span>
                      </div>
                    </td>
                    <td className="py-2 px-3 text-xs text-[var(--muted-foreground)] font-mono">{m.code}</td>
                    <td className="py-2 px-3 text-xs text-[var(--muted-foreground)]">{m.provider === "xunhupay" ? "迅虎支付" : m.provider === "epay" ? "易支付" : m.provider}</td>
                    <td className="py-2 px-3 text-xs">
                      <span className="text-[var(--foreground)]">{methodStats[m.id]?.total || 0}</span>
                      <span className="text-[var(--muted-foreground)]"> / </span>
                      <span className="text-emerald-400">{methodStats[m.id]?.success || 0}</span>
                    </td>
                    <td className="py-2 px-3 text-xs text-emerald-400">¥{methodStats[m.id]?.totalAmount?.toFixed(2) || "0.00"}</td>
                    <td className="py-2 px-3">
                      <button
                        disabled={methodLocked || showMethodForm}
                        aria-label={(m.is_active ? "停用" : "启用") + m.name}
                        onClick={() => void savePaymentMethod(m)}
                        className={`px-2 py-0.5 rounded text-xs cursor-pointer ${
                          m.is_active
                            ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-500/30"
                            : "bg-gray-100 text-gray-700 hover:bg-gray-500/30"
                        }`}
                      >
                        {m.is_active ? "已启用" : "已禁用"}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-xs text-[var(--muted-foreground)]">{m.sort_order}</td>
                    <td className="py-2 px-3">
                      <div className="flex gap-2">
                        <button disabled={methodLocked || showMethodForm} onClick={() => handleEditMethod(m)} className="text-sm text-blue-700 disabled:opacity-50">编辑</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>}

      {/* 支付订单列表 */}
      {section === "orders" && canViewBilling ? (
      <div id="payment-order-ledger" className={cardCls} data-testid="payment-order-ledger">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold tabular-nums">支付订单</h3>
            <p className="text-xs text-[var(--muted-foreground)] mt-1">订单状态来自支付记录，钱包到账状态按渠道回执与钱包流水核对。{summaryScope && ` 统计范围为${summaryScope}。`}</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              className={`${inputCls} !w-auto !py-1.5 text-xs`}
              aria-label="支付订单状态"
              value={orderStatusFilter}
              onChange={e => { setOrderStatusFilter(e.target.value); loadOrders(1, e.target.value); }}
            >
              <option value="">全部状态</option>
              <option value="pending">待支付</option>
              <option value="paid">已支付</option>
              <option value="failed">失败</option>
              <option value="expired">已过期</option>
              <option value="refunded">已退款</option>
            </select>
          </div>
        </div>

        {orderError && <p role="alert">{orderError} <button type="button" onClick={() => loadOrders(orderPage, orderStatusFilter)}>重新查询</button></p>}
        {/* 统计概览 */}
        {summaryScope && !ordersLoading && <div className="mb-4 grid grid-cols-2 gap-y-3 border-y border-[var(--border)] py-3 md:grid-cols-5">
          <div className="px-3 border-l border-[var(--border)] first:border-l-0">
            <div className="text-xs text-[var(--muted-foreground)]">总订单</div>
            <div className="text-lg font-semibold tabular-nums">{orderSummary.totalOrders}</div>
          </div>
          <div className="px-3 border-l border-[var(--border)] first:border-l-0">
            <div className="text-xs text-[var(--muted-foreground)]">订单金额合计</div>
            <div className="text-lg font-semibold tabular-nums">¥{orderSummary.totalAmount.toFixed(2)}</div>
          </div>
          <div className="px-3 border-l border-[var(--border)] first:border-l-0">
            <div className="text-xs text-[var(--muted-foreground)]">已支付订单金额</div>
            <div className="text-lg font-semibold tabular-nums">¥{orderSummary.successAmount.toFixed(2)}</div>
          </div>
          <div className="px-3 border-l border-[var(--border)] first:border-l-0">
            <div className="text-xs text-[var(--muted-foreground)]">已支付 / 待付</div>
            <div className="text-lg font-bold">
              <span className="font-semibold">{orderSummary.successCount}</span>
              <span className="text-[var(--muted-foreground)]"> / </span>
              <span className="font-semibold">{orderSummary.pendingCount}</span>
            </div>
          </div>
          <div className="px-3 border-l border-[var(--border)] first:border-l-0">
            <div className="text-xs text-[var(--muted-foreground)]">已支付占比</div>
            <div className="text-lg font-semibold tabular-nums">
              {orderSummary.totalOrders > 0 ? Math.round(orderSummary.successCount / orderSummary.totalOrders * 100) : 0}%
            </div>
          </div>
        </div>

        }
        {/* 订单表格 */}
        {orderError ? null : ordersLoading ? (
          <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">加载中...</div>
        ) : orders.length === 0 ? (
          <div className="text-center py-8 text-[var(--muted-foreground)] text-sm">暂无订单</div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-sm">
              <caption className="sr-only">会员支付订单</caption>
              <thead className="bg-[var(--muted)]/40 text-xs text-[var(--muted-foreground)]"><tr>
                {["会员", "商户订单号", "支付金额", "支付方式", "状态", "创建时间", "操作"].map(label =>
                  <th scope="col" key={label} className={`whitespace-nowrap px-3 py-2 font-medium ${label === "支付金额" ? "text-right" : ""}`}>{label}</th>)}
              </tr></thead>
              <tbody>{orders.map(o => {
                const open = expandedOrder === o.id;
                return <Fragment key={o.id}><tr className="border-t hover:bg-[var(--muted)]/25">
                  <td className="px-3 py-2.5"><strong className="font-semibold">{o.memberName || o.memberAccount || (o.memberLookupFailed ? "会员资料暂不可读" : "缺少会员资料")}</strong>
                    {o.memberName && o.memberAccount && o.memberName !== o.memberAccount && <small className="block text-[var(--muted-foreground)]">{o.memberAccount}</small>}</td>
                  <td className="max-w-88 px-3 py-2"><code className="select-all break-all text-xs">{o.trade_order_id}</code></td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">¥{o.amount?.toFixed(2)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{getPayMethodLabel(o.payment_method)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{getStatusBadge(o.status)}
                    {o.status === "paid" && <small className="block text-[var(--muted-foreground)]">{o.settlementStatus === "credited" ? "钱包已到账"
                      : o.settlementStatus === "reconciliation_required" ? "钱包待核对" : "到账证据暂不可读"}</small>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">{new Date(o.created_at).toLocaleString("zh-CN")}</td>
                  <td className="whitespace-nowrap px-3 py-2"><button type="button" aria-expanded={open} className="text-[var(--primary)]" onClick={() => { setExpandedOrder(open ? null : o.id); setCopyNotice(""); }}>{open ? "收起" : "明细"}</button>
                    {onOpenReconciliation && <button type="button" className="ml-3 text-[var(--primary)]" onClick={() => onOpenReconciliation(o.trade_order_id)}>核对原单</button>}</td>
                </tr>{open && <tr><td colSpan={7} className="border-t bg-[var(--muted)]/25 px-4 py-3">
                  <dl className="grid gap-x-5 gap-y-3 text-xs sm:grid-cols-2 xl:grid-cols-3">
                    {[
                      ["会员编号", o.user_id], ["商户订单号", o.trade_order_id], ["渠道订单号", o.platform_order_id || "未记录"],
                      ["充值内容", o.type === "credits" ? `${o.credits_amount ?? "未记录"} 积分` : "现金余额"],
                      ["支付时间", o.paid_at ? new Date(o.paid_at).toLocaleString("zh-CN") : "未记录"],
                      ...(o.settlementIssues?.length ? [["待核对项", o.settlementIssues.map(issue => ({
                        PROVIDER_CONFIRMATION_INCOMPLETE: "渠道收款凭证不完整", PAYMENT_AMOUNT_SNAPSHOT_INVALID: "订单金额需核对",
                        COMPLETED_WALLET_OPERATION_MISSING: "钱包变动需核对", MATCHING_WALLET_LEDGER_MISSING: "入账流水需核对",
                      } as Record<string,string>)[issue] || issue).join("、")]] : []),
                    ].map(([label,value]) => <div key={label}><dt className="mb-1 text-[var(--muted-foreground)]">{label}</dt><dd className="select-all break-all">{value}</dd></div>)}
                  </dl>
                  <div className="mt-3 flex items-center gap-3 text-xs">
                    <button type="button" className="text-[var(--primary)]" onClick={async () => {
                      try { await navigator.clipboard.writeText(o.trade_order_id); setCopyNotice("订单号已复制"); }
                      catch { setCopyNotice("请选择上方完整订单号复制"); }
                    }}>复制单号</button>
                    <span role="status">{copyNotice}</span>
                  </div>
                </td></tr>}</Fragment>;
              })}</tbody>
            </table>
          </div>
        )}

        {orderTotal > 20 && (
          <div className="flex items-center justify-center gap-3 mt-4">
            <button onClick={() => loadOrders(orderPage - 1, orderStatusFilter)} disabled={orderPage <= 1} className="text-xs px-3 py-1.5 bg-[var(--border)]/30 rounded-lg disabled:opacity-50">上一页</button>
            <span className="text-xs text-[var(--muted-foreground)]">{orderPage} / {Math.ceil(orderTotal / 20)}</span>
            <button onClick={() => loadOrders(orderPage + 1, orderStatusFilter)} disabled={orderPage >= Math.ceil(orderTotal / 20)} className="text-xs px-3 py-1.5 bg-[var(--border)]/30 rounded-lg disabled:opacity-50">下一页</button>
          </div>
        )}
      </div>
      ) : section === "orders" && hasBillingViewPermission ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900" data-testid="payment-orders-permission-required">
          <p className="font-semibold">验证管理员身份后可查看支付订单。</p>
          <button type="button" className="mt-2 underline" onClick={onRequestUnlock}>验证并查看</button>
        </section>
      ) : null}
    </div>
  );
}

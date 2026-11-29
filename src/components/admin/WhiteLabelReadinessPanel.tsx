"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Clipboard, Globe2, ImageUp, LockKeyhole, RefreshCw, Save } from "lucide-react";
import { WhiteLabelPublicSite } from "@/components/white-label-public-site";
import type { PlatformBrandAssetPurpose } from "@/lib/branding/contracts";
import type { WhiteLabelProfileSummary } from "@/lib/server/white-label-profile";
import {
  DEFAULT_WHITE_LABEL_APPEARANCE, parseWhiteLabelAppearance, WHITE_LABEL_FONTS, WHITE_LABEL_LAYOUTS,
  type WhiteLabelAppearance,
} from "@/lib/white-label-appearance";
import "./white-label-readiness.css";

const API = "/api/admin/white-label";
const ASSETS = [
  ["logo_square", "品牌标志"],
  ["login_background", "首页封面"],
  ["favicon", "浏览器标签图标"],
  ["social_share", "分享预览图"],
  ["contact_wechat_qr_primary", "微信联系二维码"],
  ["contact_wechat_qr_secondary", "备用微信二维码"],
] as const satisfies ReadonlyArray<readonly [PlatformBrandAssetPurpose, string]>;

type Assets = Partial<Record<PlatformBrandAssetPurpose, string>>;
type Form = {
  profileId: string | null;
  expectedRevision: number;
  hostname: string;
  brandName: string;
  brandShortName: string;
  brandSlogan: string;
  brandDescription: string;
  contact: WhiteLabelProfileSummary["contact"];
  appearance: WhiteLabelAppearance;
  assetIds: Assets;
};
type Action = "save-draft" | "verify-domain" | "publish" | "check-access" | "set-access";
const sections = {brand:"品牌资料",appearance:"外观预览",contact:"公开联系",assets:"品牌素材",domain:"域名验证",release:"发布与访问"} as const;
type Section = keyof typeof sections;
type LocalPreview = { id: string; url: string };

const EMPTY: Form = {
  profileId: null, expectedRevision: 0, hostname: "",
  brandName: "", brandShortName: "", brandSlogan: "", brandDescription: "",
  contact: { name: "", wechat: "", phone: "", email: "" },
  appearance: DEFAULT_WHITE_LABEL_APPEARANCE,
  assetIds: {},
};

function fromProfile(p: WhiteLabelProfileSummary | null): Form {
  return p ? {
    profileId: p.profileId, expectedRevision: p.revision, hostname: p.hostname,
    brandName: p.brandName, brandShortName: p.brandShortName, brandSlogan: p.brandSlogan, brandDescription: p.brandDescription,
    contact: p.contact, appearance: p.appearance, assetIds: p.draftAssetIds,
  } : EMPTY;
}

function timeLabel(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

const CHECK_MESSAGES: Record<string, string> = {
  ACCESS_VERIFIED: "客户域名已通过 DNS、证书和当前发布版本核对。",
  GATEWAY_TARGET_NOT_CONFIGURED: "服务器尚未配置客户域名的接入地址。",
  DNS_OWNERSHIP_MISMATCH: "暂未查到匹配的 TXT 记录。请核对记录名和值，再检查一次。",
  DNS_ROUTE_MISMATCH: "客户域名尚未通过 CNAME 指向平台的接入地址。",
  GATEWAY_CERTIFICATE_INVALID: "网关返回的证书无效或与客户域名不匹配。",
  GATEWAY_UNREACHABLE: "接入地址暂未响应 HTTPS。请检查网关是否已为此域名启用访问。",
  GATEWAY_RESPONSE_INVALID: "网关未返回该域名的品牌首页。请检查虚拟主机和反代规则。",
  GATEWAY_BRAND_MISMATCH: "网关返回的品牌版本与当前发布不一致。请核对转发的域名和服务。",
  PUBLIC_SITE_PAUSED: "此站点已暂停公开访问。",
  PUBLISH_BRAND_FIRST: "解析已核对。发布品牌后，可继续检查证书和公开版本。",
};

export default function WhiteLabelReadinessPanel({ token, profileId, section, onSectionChange, onSaved, onRequestUnlock, onDirtyChange }: {
  profileId: string | null; section: Section; onSectionChange: (s:Section) => void; onSaved:(id:string)=>void;
  token: string;
  onRequestUnlock: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [profiles, setProfiles] = useState<WhiteLabelProfileSummary[]>([]);
  const [cnameTarget, setCnameTarget] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saved, setSaved] = useState<Form>(EMPTY);
  const initialId = useRef(profileId);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [needsReadback, setNeedsReadback] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [previews, setPreviews] = useState<Partial<Record<PlatformBrandAssetPurpose, LocalPreview>>>({});
  const [storedPreviews, setStoredPreviews] = useState<Assets>({});
  const uploadUrls = useRef(new Set<string>());
  const active = profiles.find(profile => profile.profileId === form.profileId) ?? null;
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const readState = useCallback(async () => {
    const response = await fetch(API, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(payload.state?.profiles)) throw new Error(payload.error || "贴牌配置暂不可读取");
    return { profiles: payload.state.profiles as WhiteLabelProfileSummary[], target: typeof payload.cnameTarget === "string" ? payload.cnameTarget : null };
  }, [token]);

  const select = useCallback((profile: WhiteLabelProfileSummary | null) => {
    uploadUrls.current.forEach(url => URL.revokeObjectURL(url));
    uploadUrls.current.clear();
    setPreviews({});
    const next = fromProfile(profile);
    setForm(next);
    setSaved(next);
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    void readState().then(next => {
      if (!live) return;
      setProfiles(next.profiles);
      setCnameTarget(next.target);
      const selected = next.profiles.find(item => item.profileId === initialId.current);
      if (initialId.current && !selected) throw Error("该站点不存在，请返回站点名录。");
      select(selected ?? null);
    }).catch(caught => { if (live) setError(caught.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [readState, select]);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => { uploadUrls.current.forEach(url => URL.revokeObjectURL(url)); }, []);
  useEffect(() => {
    setStoredPreviews({});
    if (!active) return;
    const controller = new AbortController();
    const objectUrls: string[] = [];
    for (const [purpose, id] of Object.entries(active.draftAssetIds)) {
      const query = new URLSearchParams({ profileId: active.profileId, assetId: id });
      void fetch(API + "?" + query, {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        signal: controller.signal,
      }).then(async response => {
        if (!response.ok) return;
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        setStoredPreviews(value => ({ ...value, [purpose]: url }));
      }).catch(() => undefined);
    }
    return () => {
      controller.abort();
      objectUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [active, token]);

  const images: Assets = {};
  for (const [purpose] of ASSETS) {
    const id = form.assetIds[purpose];
    if (!id) continue;
    if (previews[purpose]?.id === id) images[purpose] = previews[purpose]?.url;
    else if (active?.draftAssetIds[purpose] === id) images[purpose] = storedPreviews[purpose];
  }

  const reload = async () => {
    if (dirty && !window.confirm("用服务器配置替换当前未保存的编辑？")) return;
    setWorking("reload"); setError(""); setNotice("");
    try {
      const next = await readState();
      setProfiles(next.profiles); setCnameTarget(next.target);
      select(next.profiles.find(profile => profile.profileId === form.profileId) ?? null);
      setNeedsReadback(false);
      setNotice("已重新读取服务器配置。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读取失败");
    } finally { setWorking(""); }
  };

  const write = async (action: Action, paused?: boolean) => {
    if (working || needsReadback || (action !== "save-draft" && (!active || dirty))) return;
    if (action === "publish" && !window.confirm("将当前品牌资料发布到 " + active!.hostname + "？")) return;
    if (action === "set-access" && !window.confirm(paused ? "暂停后访客将无法访问此域名，已发布资料会保留。确认暂停？" : "恢复访问后会公开该域名的最后一个发布版本。确认恢复？")) return;
    setWorking(action); setError(""); setNotice("");
    let accepted = false;
    try {
      const appearance = action === "save-draft" ? parseWhiteLabelAppearance(form.appearance) : null;
      const response = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify(action === "save-draft" ? { action, ...form, appearance }
          : { action, profileId: active?.profileId, expectedRevision: active?.revision, paused }),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 428) { onRequestUnlock(); setError("解锁后重新确认此操作。"); return; }
      if (!response.ok) {
        if (response.status === 409 || response.status >= 500) setNeedsReadback(true);
        throw new Error(payload.error || "操作未完成");
      }
      accepted = true;
      const next = await readState();
      const profileId = payload.receipt?.profileId || active?.profileId;
      const profile = next.profiles.find(item => item.profileId === profileId);
      if (!profile || (action !== "check-access" && profile.revision !== payload.receipt?.revision)
        || (action === "publish" && (!profile.publishedReleaseId || profile.publishedReleaseId !== payload.receipt?.publishedReleaseId))
        || (action === "set-access" && profile.paused !== paused)
        || (action === "save-draft" && JSON.stringify(profile.appearance) !== JSON.stringify(appearance))
        || (action === "check-access" && (!payload.check || profile.accessCheck?.checkedAt !== payload.check.checkedAt))) {
        throw new Error("服务器已收到请求，但读回结果不一致。请重新读取后再操作。");
      }
      setProfiles(next.profiles); setCnameTarget(next.target); select(profile);
      setNeedsReadback(false);
      onSaved(profile.profileId);
      if (action === "save-draft") setNotice("草稿已保存。确认预览后，可在「发布与访问」中发布。");
      if (action === "verify-domain") {
        if (payload.verified) setNotice("已验证域名归属。");
        else setError("暂未查到匹配的 TXT 记录。请核对解析后再次验证。");
      }
      if (action === "publish") setNotice("品牌版本已发布。请检查公开访问，核对域名解析、证书和发布版本。");
      if (action === "set-access") setNotice(paused ? "公开访问已暂停。" : "公开访问已恢复。请重新检查域名访问。");
      if (action === "check-access") {
        const message = CHECK_MESSAGES[payload.check.code] || "暂未确认公开访问，请检查服务器接入。";
        if (payload.check.code === "ACCESS_VERIFIED") setNotice(message);
        else setError(message);
      }
    } catch (caught) {
      if (accepted || caught instanceof TypeError) setNeedsReadback(true);
      setError(caught instanceof Error ? caught.message : "贴牌配置操作失败");
    } finally { setWorking(""); }
  };

  const uploadAsset = async (purpose: PlatformBrandAssetPurpose, file: File | null) => {
    if (!file || !active || working || needsReadback) return;
    setWorking(purpose); setError(""); setNotice("");
    try {
      const upload = new FormData();
      upload.set("action", "upload-asset");
      upload.set("profileId", active.profileId);
      upload.set("expectedRevision", String(active.revision));
      upload.set("purpose", purpose);
      upload.set("file", file);
      const response = await fetch(API, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Idempotency-Key": crypto.randomUUID() },
        body: upload,
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 428) { onRequestUnlock(); setError("解锁后重新上传素材。"); return; }
      if (response.status === 409) setNeedsReadback(true);
      if (!response.ok || !payload.asset?.id || payload.asset.purpose !== purpose) throw new Error(payload.error || "素材上传失败");
      const old = previews[purpose]?.url;
      if (old) { URL.revokeObjectURL(old); uploadUrls.current.delete(old); }
      const url = URL.createObjectURL(file);
      uploadUrls.current.add(url);
      setPreviews(current => ({ ...current, [purpose]: { url, id: payload.asset.id } }));
      setForm(current => ({ ...current, assetIds: { ...current.assetIds, [purpose]: payload.asset.id } }));
      setNotice("已上传素材。保存草稿后可重新读取预览。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "上传失败");
    } finally { setWorking(""); }
  };

  const removeAsset = (purpose: PlatformBrandAssetPurpose) => {
    setForm(current => {
      const assetIds = { ...current.assetIds };
      delete assetIds[purpose];
      return { ...current, assetIds };
    });
    const url = previews[purpose]?.url;
    if (url) { URL.revokeObjectURL(url); uploadUrls.current.delete(url); }
    setPreviews(current => ({ ...current, [purpose]: undefined }));
  };

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch { setError("无法自动复制，请选中记录手动复制。"); }
  };

  const owned = active?.ownershipStatus === "verified" && active?.claimStatus === "verified";
  const lastCheck = active?.accessCheck?.hostname === active?.hostname && active?.accessCheck?.publishedReleaseId === active?.publishedReleaseId
    ? active?.accessCheck : null;
  const hasGoodCheck = lastCheck?.code === "ACCESS_VERIFIED" && Boolean(lastCheck.certificateExpiresAt &&
    Date.parse(lastCheck.certificateExpiresAt) > Date.now() && Date.now() - Date.parse(lastCheck.checkedAt) < 86400000);
  const openWebsite = Boolean(owned && !active?.paused && active?.publishedReleaseId && hasGoodCheck);
  const actionLocked = Boolean(working || loading || needsReadback);
  const label = form.profileId ? form.brandName || "客户站点" : "新建客户站点";
  const setAppearance = (next: Partial<WhiteLabelAppearance>) => setForm(current => ({ ...current, appearance: { ...current.appearance, ...next } }));

  return <section data-testid="white-label-workspace" className="wl-admin">
    <div className="wl-site-edit">
      <div className="wl-admin-editor">
        <div className="wl-editor-heading">
          <div><h2>{label}</h2>{active && <p>{active.hostname} · {active.paused ? "已暂停" : active.publishedReleaseId ? "品牌已发布" : "草稿"}</p>}</div>
          <button type="button" className="wl-action wl-editor-refresh" onClick={() => void reload()} disabled={actionLocked && !needsReadback}><RefreshCw size={15}/>重新读取</button>
          <button type="button" data-testid="white-label-save-draft" className="wl-action wl-primary"
            disabled={actionLocked || !dirty || !form.brandName.trim() || !form.hostname.trim()} onClick={() => void write("save-draft")}>
            <Save size={16} />{working === "save-draft" ? "保存中…" : "保存草稿"}
          </button>
        </div>
        <nav className="wl-editor-nav" aria-label="贴牌配置">
          {(Object.keys(sections) as Section[]).map(s => <button key={s} type="button" aria-current={section===s ? "page" : undefined} onClick={()=>onSectionChange(s)}>{sections[s]}</button>)}
          {dirty && <span>有未保存修改</span>}
        </nav>
        {(error || notice || needsReadback) && <div className={error ? "wl-feedback wl-feedback-error" : "wl-feedback"} role={error ? "alert" : "status"}>
          {error || notice}{needsReadback && <p>请重新读取服务器状态后再提交。</p>}
        </div>}
        {section !== "domain" && section !== "release" ? <div className={"wl-brand-columns wl-section-" + section}>
          <div className="wl-editor-fields">
            <fieldset hidden={section!=="brand"} disabled={actionLocked}>
              <legend>品牌资料</legend>
              <div className="wl-fields-grid">
                <label>品牌名称<input value={form.brandName} maxLength={120} placeholder="例如 山海内容科技" onChange={event => setForm({ ...form, brandName: event.target.value })} /></label>
                <label>客户域名<input value={form.hostname} disabled={Boolean(owned || active?.publishedReleaseId)} maxLength={230} placeholder="brand.customer.com" autoCapitalize="none" spellCheck={false} onChange={event => setForm({ ...form, hostname: event.target.value })} /></label>
                <label>品牌简称<input value={form.brandShortName} maxLength={60} onChange={event => setForm({ ...form, brandShortName: event.target.value })} /></label>
                <label>公司名称<input value={form.appearance.companyName} maxLength={120} onChange={event => setAppearance({ companyName: event.target.value })} /></label>
                <label>公开署名<input value={form.appearance.publicName} maxLength={80} placeholder="个人名或团队名" onChange={event => setAppearance({ publicName: event.target.value })} /></label>
                <label>品牌标语<input data-testid="white-label-brand-slogan" value={form.brandSlogan} maxLength={120} onChange={event => setForm({ ...form, brandSlogan: event.target.value })} /></label>
              </div>
              <label>首页导语<input value={form.appearance.welcomeMessage} maxLength={180} onChange={event => setAppearance({ welcomeMessage: event.target.value })} /></label>
              <label>品牌说明<textarea data-testid="white-label-brand-description" rows={3} value={form.brandDescription} maxLength={500} onChange={event => setForm({ ...form, brandDescription: event.target.value })} /></label>
            </fieldset>
            <fieldset hidden={section!=="appearance"} disabled={actionLocked}>
              <legend>外观</legend>
              <div className="wl-fields-grid">
                <label>标题字体<select value={form.appearance.font} onChange={event => setAppearance({ font: event.target.value as WhiteLabelAppearance["font"] })}>
                  {Object.entries(WHITE_LABEL_FONTS).map(([id, value]) => <option key={id} value={id}>{value.label}</option>)}</select></label>
                <label>页面版式<select value={form.appearance.layout} onChange={event => setAppearance({ layout: event.target.value as WhiteLabelAppearance["layout"] })}>
                  {Object.entries(WHITE_LABEL_LAYOUTS).map(([id, value]) => <option key={id} value={id}>{value}</option>)}</select></label>
                <label>主色<input type="color" value={form.appearance.primary} onChange={event => setAppearance({ primary: event.target.value })} /></label>
                <label>强调色<input type="color" value={form.appearance.accent} onChange={event => setAppearance({ accent: event.target.value })} /></label>
              </div>
            </fieldset>
            <fieldset hidden={section!=="contact"} disabled={actionLocked}>
              <legend>公开联系方式</legend>
              <div className="wl-fields-grid">
                {([["name", "联系人", 80], ["wechat", "微信号", 80], ["phone", "联系电话", 40], ["email", "联系邮箱", 254]] as const).map(([key, title, max]) =>
                  <label key={key}>{title}<input value={form.contact[key]} maxLength={max} type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
                    onChange={event => setForm({ ...form, contact: { ...form.contact, [key]: event.target.value } })} /></label>
                )}
              </div>
            </fieldset>
            <details hidden={section!=="assets"} open className="wl-assets" data-testid="white-label-wechat-qr-settings">
              <summary>品牌素材与二维码 <small>{ASSETS.filter(([key]) => form.assetIds[key]).length} / {ASSETS.length} 已选</small></summary>
              {!active && <p>先保存草稿，再上传图片。支持不超过 5 MB 的 PNG、JPEG 或 WebP。</p>}
              <div className="wl-asset-grid">{ASSETS.map(([purpose, title]) =>
                <div className="wl-asset-row" data-testid={"white-label-" + purpose} key={purpose}>
                  {images[purpose] ? <img src={images[purpose]} alt={title + "预览"} /> : <ImageUp size={22} aria-hidden="true" />}
                  <div><strong>{title}</strong>
                    <label className="wl-upload">{working === purpose ? "上传中…" : form.assetIds[purpose] ? "替换图片" : "上传图片"}
                      <input type="file" aria-label={"上传" + title} accept="image/png,image/jpeg,image/webp" disabled={!active || actionLocked}
                        onChange={event => { void uploadAsset(purpose, event.target.files?.[0] ?? null); event.target.value = ""; }} />
                    </label>
                    {form.assetIds[purpose] && <button type="button" className="wl-text-action" disabled={actionLocked} onClick={() => removeAsset(purpose)}>移除</button>}
                  </div>
                </div>)}</div>
            </details>
          </div>
          <div className="wl-preview" hidden={section!=="appearance"}>
            <div className="wl-preview-label"><strong>首页预览</strong><span>{form.hostname || "尚未填写域名"}</span></div>
            <WhiteLabelPublicSite preview content={{
              name: form.brandName, shortName: form.brandShortName, slogan: form.brandSlogan, description: form.brandDescription,
              contact: form.contact, appearance: form.appearance, images,
            }} />
          </div>
        </div> : <div className="wl-domain-body" data-testid="white-label-publish-chain">
          {!active ? <p>保存品牌名称和客户域名后，系统会生成用于确认归属的 DNS 记录。</p> : <>
            <div className="wl-domain-overview">
              <div><Globe2 size={20} /><strong>{active.hostname}</strong><span>{openWebsite ? "公开访问已通过检查" : active.paused ? "公开访问已暂停" : active.publishedReleaseId ? "品牌已发布，查看接入检查" : "待发布"}</span></div>
              {openWebsite && <a className="wl-action" href={"https://" + active.hostname + "/"} target="_blank" rel="noopener noreferrer">打开品牌站<ArrowUpRight size={16} /></a>}
            </div>
            <section className="wl-domain-step" hidden={section!=="domain"}>
              <h3>配置 DNS</h3>
              <p>在客户域名的 DNS 管理页面添加记录。TXT 确认归属，CNAME 将访问指向你的服务器。</p>
              <dl className="wl-dns-list">
                <div><dt>TXT · 记录名</dt><dd><code>{active.expectedTxtName}</code><button className="wl-action wl-icon" type="button" aria-label="复制 TXT 记录名" onClick={() => void copy("txt-name", active.expectedTxtName)}>{copied === "txt-name" ? <Check size={15} /> : <Clipboard size={15} />}</button></dd></div>
                <div><dt>TXT · 记录值</dt><dd><code>{"zimeiti-verification=" + active.expectedTxtValue}</code><button className="wl-action wl-icon" type="button" aria-label="复制 TXT 记录值" onClick={() => void copy("txt-value", "zimeiti-verification=" + active.expectedTxtValue)}>{copied === "txt-value" ? <Check size={15} /> : <Clipboard size={15} />}</button></dd></div>
                <div><dt>CNAME · 记录名</dt><dd><code>{active.hostname}</code><button className="wl-action wl-icon" type="button" aria-label="复制 CNAME 记录名" onClick={() => void copy("cname-name", active.hostname)}>{copied === "cname-name" ? <Check size={15} /> : <Clipboard size={15} />}</button></dd></div>
                <div><dt>CNAME · 目标</dt><dd><code>{cnameTarget || "等待平台配置接入地址"}</code>{cnameTarget && <button className="wl-action wl-icon" type="button" aria-label="复制 CNAME 目标" onClick={() => void copy("target", cnameTarget)}>{copied === "target" ? <Check size={15} /> : <Clipboard size={15} />}</button>}</dd></div>
              </dl>
              <div className="wl-domain-actions"><button className="wl-action" type="button" disabled={actionLocked || dirty}
                onClick={() => void write("verify-domain")}>{working === "verify-domain" ? "验证中…" : owned ? "重新验证归属" : "验证域名归属"}</button><span>{owned ? "TXT 归属已确认" : "等待归属验证"}</span></div>
            </section>
            <section className="wl-domain-step" hidden={section!=="release"}>
              <h3>发布品牌</h3><p>只发布已保存的草稿。公开页面使用当前发布版本，编辑中的资料保留在后台。</p>
              <div className="wl-domain-actions">
                <button type="button" data-testid="white-label-publish" className="wl-action wl-primary" disabled={actionLocked || dirty || !owned || !active.hasPendingDraft}
                  onClick={() => void write("publish")}>{working === "publish" ? "发布中…" : "发布品牌版本"}</button>
                {active.publishedReleaseId && <span>已发布第 {active.brandGeneration} 版{active.hasPendingDraft && " · 有新草稿"}</span>}
              </div>
            </section>
            <section className="wl-domain-step" hidden={section!=="release"}>
              <h3>检查访问与 HTTPS</h3><p>检查 CNAME 是否指向接入地址，证书是否有效，以及对外返回的品牌是否为当前发布版本。</p>
              <dl className="wl-checks">
                <div><dt>TXT 归属</dt><dd>{owned ? "已验证" : "待验证"}</dd></div>
                <div><dt>DNS 指向</dt><dd>{lastCheck?.routing === "passed" ? "检查通过" : lastCheck?.routing === "failed" ? "指向不一致" : "待检查"}</dd></div>
                <div><dt>HTTPS 与品牌版本</dt><dd>{hasGoodCheck && !active.paused ? "检查通过" : lastCheck?.https === "failed" ? "未通过" : "待检查"}</dd></div>
              </dl>
              {lastCheck && <p>最近检查 {timeLabel(lastCheck.checkedAt)}{lastCheck.certificateExpiresAt && " · 证书到期 " + timeLabel(lastCheck.certificateExpiresAt)}</p>}
              <div className="wl-domain-actions">
                <button type="button" className="wl-action" disabled={actionLocked || dirty || !owned || !cnameTarget || active.paused}
                  onClick={() => void write("check-access")}>{working === "check-access" ? "检查中…" : "检查公开访问"}</button>
                {active.publishedReleaseId && <button type="button" className="wl-action" disabled={actionLocked || dirty || (active.paused && !owned)}
                  onClick={() => void write("set-access", !active.paused)}>{active.paused ? "恢复公开访问" : "暂停公开访问"}</button>}
              </div>
            </section>
          </>}
          <div className="wl-safety-note"><LockKeyhole size={17} /><p>品牌站将学员带到平台注册。注册成功后，可在此站点的注册会员和运营数据中查看。</p></div>
        </div>}
      </div>
    </div>
  </section>;
}

"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Settings = {
  revision: number;
  profile_key: string;
  price_cents: number;
  show_in_profile: boolean;
  additional_profile_key: string | null;
  additional_price_cents: number | null;
  additional_online_checkout: boolean;
  popup_profile_key: string;
  popup_price_cents: number | null;
  show_on_trial_exhaustion: boolean;
  profile_online_checkout: boolean; popup_online_checkout: boolean;
  profile_headline: string; profile_blurb: string; popup_headline: string; popup_blurb: string;
};
type Template = { profile_key: string; name: string; version: number };
const endpoint = "/api/admin/member-packages/upgrade-offer";

export function MemberUpgradeSettings({ token, canManage, onUnlock }: {
  token: string | null; canManage: boolean; onUnlock: () => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [profilePrice, setProfilePrice] = useState("");
  const [popupPrice, setPopupPrice] = useState("");
  const [additionalPrice, setAdditionalPrice] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = useCallback((value: Settings) => {
    setSettings(value);
    setProfilePrice(String(value.price_cents / 100));
    setAdditionalPrice(value.additional_price_cents == null ? "" : String(value.additional_price_cents / 100));
    setPopupPrice(value.popup_price_cents === null ? "" : String(value.popup_price_cents / 100));
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) return;
    try {
      const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (signal?.aborted) return;
      apply(result.settings);
      setTemplates(result.templates);
      setMessage("");
    } catch (error) {
      if (!signal?.aborted) setMessage(error instanceof Error ? error.message : "读取失败");
    }
  }, [token, apply]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const mainCents = Math.round(Number(profilePrice) * 100);
  const secondCents = Math.round(Number(additionalPrice) * 100);
  const prices = new Map([[settings?.profile_key, mainCents], [settings?.additional_profile_key, secondCents]]);
  const formal = prices.get("formal_member");
  const premium = prices.get("super_vip");
  const difference = formal && premium ? premium - formal : null;
  const invalidPrice = difference !== null && difference <= 0;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || !token || busy || invalidPrice) return;
    if (!canManage) { onUnlock(); return; }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          revision: settings.revision, profileKey: settings.profile_key, popupProfileKey: settings.popup_profile_key,
          priceCents: mainCents, popupPriceCents: popupPrice.trim() ? Math.round(Number(popupPrice) * 100) : null,
          profileCheckout: settings.profile_online_checkout, popupCheckout: settings.popup_online_checkout,
          additionalProfileKey: settings.additional_profile_key,
          additionalPriceCents: settings.additional_profile_key ? secondCents : null,
          additionalCheckout: Boolean(settings.additional_profile_key && settings.additional_online_checkout),
          showInProfile: settings.show_in_profile, showOnTrialExhaustion: settings.show_on_trial_exhaustion,
          profileHeadline: settings.profile_headline, profileBlurb: settings.profile_blurb,
          popupHeadline: settings.popup_headline, popupBlurb: settings.popup_blurb,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "保存失败");
      apply(result.settings);
      setMessage("会员升级设置已保存");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally { setBusy(false); }
  };

  const selectClass = "rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2";
  return <section id="member-purchase-settings" className="mt-5 scroll-mt-20 rounded-xl border border-[var(--border)] p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold">线上开通与升级弹窗</h3>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">套餐名称、说明、有效期、赠送额度和功能来自已发布的模板。改名后等级不变，已下单的价格和权益保留。</p>
      </div>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void load()}>重新读取</Button>
    </div>
    {settings && <form onSubmit={save} className="space-y-4">
      <div className="grid grid-cols-2 gap-5">
        <fieldset disabled={busy} className="grid gap-2 rounded-lg border border-[var(--border)] p-3">
          <legend className="px-1 font-medium">个人中心订购</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.show_in_profile} onChange={e => setSettings({ ...settings, show_in_profile: e.target.checked })} /> 展示会员套餐</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.profile_online_checkout} onChange={e => setSettings({ ...settings, profile_online_checkout: e.target.checked })} /> 允许第一档微信开通</label>
          <label className="grid gap-1 text-sm">第一档套餐
            <select className={selectClass} value={settings.profile_key} onChange={e => setSettings({ ...settings, profile_key: e.target.value })}>
              {templates.filter(template => template.profile_key !== settings.additional_profile_key)
                .map(template => <option key={template.profile_key} value={template.profile_key}>{template.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">订购区标题<Input value={settings.profile_headline} maxLength={60} required onChange={e => setSettings({ ...settings, profile_headline: e.target.value })} /></label>
          <label className="grid gap-1 text-sm">订购区说明<Input value={settings.profile_blurb} maxLength={240} onChange={e => setSettings({ ...settings, profile_blurb: e.target.value })} /></label>
          <label className="grid gap-1 text-sm">第一档售价（元）<Input type="number" required min="0.01" max={settings.profile_online_checkout ? 50000 : 1000000} step="0.01" value={profilePrice} onChange={e => setProfilePrice(e.target.value)} /></label>
          <div className="mt-2 grid gap-2 border-t border-[var(--border)] pt-3">
            <label className="grid gap-1 text-sm">第二档套餐
              <select className={selectClass} value={settings.additional_profile_key ?? ""} onChange={e => {
                setSettings({ ...settings, additional_profile_key: e.target.value || null, additional_online_checkout: Boolean(e.target.value) && settings.additional_online_checkout });
                setAdditionalPrice("");
              }}>
                <option value="">不展示第二档</option>
                {templates.filter(template => template.profile_key !== settings.profile_key)
                  .map(template => <option key={template.profile_key} value={template.profile_key}>{template.name}</option>)}
              </select>
            </label>
            {settings.additional_profile_key && <>
              <label className="grid gap-1 text-sm">第二档售价（元）<Input type="number" required min="0.01" max={settings.additional_online_checkout ? 50000 : 1000000}
                step="0.01" value={additionalPrice} onChange={e => setAdditionalPrice(e.target.value)} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.additional_online_checkout}
                onChange={e => setSettings({ ...settings, additional_online_checkout: e.target.checked })} /> 允许第二档微信开通</label>
              {invalidPrice ? <p role="alert" className="text-sm text-[var(--destructive)]">超级 VIP 售价须高于正式会员售价</p>
                : difference !== null && <div role="status" className="rounded-lg bg-[var(--muted)] px-3 py-2 text-sm">
                  <p className="font-medium tabular-nums">升级补差价　¥{(difference / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2 })}</p>
                  <p className="mt-1 text-[var(--text-secondary)]">按当前两档售价计算。有效正式会员升级时，只补发积分和钱包赠送差额。</p>
                </div>}
            </>}
          </div>
        </fieldset>
        <fieldset disabled={busy} className="grid content-start gap-2 rounded-lg border border-[var(--border)] p-3">
          <legend className="px-1 font-medium">体验积分用完</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.show_on_trial_exhaustion} onChange={e => setSettings({ ...settings, show_on_trial_exhaustion: e.target.checked })} /> 自动提示升级</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.popup_online_checkout} onChange={e => setSettings({ ...settings, popup_online_checkout: e.target.checked })} /> 允许在弹窗内微信开通</label>
          <label className="grid gap-1 text-sm">推荐套餐
            <select className={selectClass} value={settings.popup_profile_key} onChange={e => setSettings({ ...settings, popup_profile_key: e.target.value })}>
              {templates.map(template => <option key={template.profile_key} value={template.profile_key}>{template.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">弹窗标题<Input value={settings.popup_headline} maxLength={60} required onChange={e => setSettings({ ...settings, popup_headline: e.target.value })} /></label>
          <label className="grid gap-1 text-sm">弹窗说明<Input value={settings.popup_blurb} maxLength={240} onChange={e => setSettings({ ...settings, popup_blurb: e.target.value })} /></label>
          <label className="grid gap-1 text-sm">推荐价格（元）<Input type="number" required={settings.popup_online_checkout} min="0.01" max={settings.popup_online_checkout ? 50000 : 1000000} step="0.01" value={popupPrice} onChange={e => setPopupPrice(e.target.value)} /></label>
        </fieldset>
      </div>
      <Button type="submit" disabled={busy || invalidPrice}>{busy ? "保存中…" : canManage ? "保存升级设置" : "解锁后保存"}</Button>
    </form>}
    {message && <p className="mt-2 text-sm" role="status">{message}</p>}
  </section>;
}

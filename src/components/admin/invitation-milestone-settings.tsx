"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Settings = { revision: number; direct_registration_points: number; registration_points: number; activation_points: number };
const endpoint = "/api/admin/member-packages/invitation-rewards";

export function InvitationMilestoneSettings({ token, canManage, onUnlock, onOpenInvitations }: {
  token: string | null; canManage: boolean; onUnlock: () => void; onOpenInvitations?: () => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void fetch(endpoint, { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        if (!controller.signal.aborted) { setSettings(result.settings); setMessage(""); }
      })
      .catch(error => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "读取失败"); });
    return () => controller.abort();
  }, [token, revision]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || !token || busy) return;
    if (!canManage) { onUnlock(); return; }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          revision: settings.revision,
          directRegistrationPoints: settings.direct_registration_points,
          registrationPoints: settings.registration_points,
          activationPoints: settings.activation_points,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setSettings(result.settings);
      setMessage("邀请奖励设置已保存");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  return <section className="mt-5 rounded-xl border border-[var(--border)] p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold">注册与邀请奖励</h3>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">无邀请码注册的体验积分发给新人。使用邀请码注册的新人按上方体验包发放。邀请人按好友登记时的额度领奖，填 0 可关闭对应邀请奖励。</p>
      </div>
      <div className="flex shrink-0 gap-2">
        {onOpenInvitations && <Button type="button" size="sm" variant="outline" onClick={onOpenInvitations}>查看邀请关系</Button>}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setRevision(value => value + 1)}>重新读取</Button>
      </div>
    </div>
    {settings && <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <label className="grid gap-1 text-sm">无邀请码注册给新人（积分）
          <Input type="number" step="1" min="1" max="10000000" required disabled={busy} value={settings.direct_registration_points} onChange={event => setSettings({ ...settings, direct_registration_points: event.target.valueAsNumber })} />
        </label>
        <label className="grid gap-1 text-sm">好友注册给邀请人（积分）
          <Input type="number" step="1" min="0" max="10000000" required disabled={busy} value={settings.registration_points} onChange={event => setSettings({ ...settings, registration_points: event.target.valueAsNumber })} />
        </label>
        <label className="grid gap-1 text-sm">好友开通正式会员给邀请人（积分）
          <Input type="number" step="1" min="0" max="10000000" required disabled={busy} value={settings.activation_points} onChange={event => setSettings({ ...settings, activation_points: event.target.valueAsNumber })} />
        </label>
      </div>
      <Button type="submit" disabled={busy}>{busy ? "保存中…" : canManage ? "保存奖励设置" : "解锁后保存"}</Button>
    </form>}
    {message && <p className="mt-2 text-sm" role="status">{message}</p>}
  </section>;
}

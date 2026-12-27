'use client';

import { SubPageHeader } from '@/components/sub-page-header';
import { VoiceStudioAdminTab } from '@/components/admin/VoiceStudioAdminTab';
import { AdminSensitiveUnlockControl, useAdminStepUpReady } from '@/components/admin/admin-sensitive-unlock-control';
import type { AdminAccessClientState } from '@/lib/admin-governance';
import { useApp } from '@/contexts/app-context';
import { safeGetItem } from '@/lib/safe-storage';
import { STORAGE_KEYS } from '@/lib/storage-keys';
import { Settings } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

function VerifiedVoicePanel({ token }: { token: string }) {
  const [access, setAccess] = useState<AdminAccessClientState | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const unlocked = useAdminStepUpReady(access?.stepUp.status, access?.stepUp.expiresAt);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setFailed(false);
    try {
      const response = await fetch('/api/admin/access-control/self', {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: request.signal,
      });
      if (!response.ok) throw new Error('Access check failed');
      const state: AdminAccessClientState = await response.json();
      if (!state?.stepUp || !Array.isArray(state.access?.permissionKeys)) throw new Error('Invalid access response');
      if (request.signal.aborted) return null;
      setAccess(state);
      return state;
    } catch {
      if (!request.signal.aborted) {
        setAccess(null);
        setFailed(true);
      }
      return null;
    }
  }, [token]);

  useEffect(() => {
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      pending.current?.abort();
    };
  }, [refresh]);

  if (failed) return <div role="alert">暂时无法核验管理权限。<button type="button" className="ml-2 underline" onClick={() => void refresh()}>重新核验</button></div>;
  if (!access) return <p role="status">正在核验管理权限…</p>;
  if (access.access.authorityStatus !== 'ready' || !access.access.integrityValid || !access.access.profileActive
    || !access.access.permissionKeys.includes('models.manage')) {
    return <p role="status">当前账号没有音色管理权限。</p>;
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-end gap-3">
        {!unlocked && <p role="status" className="mr-auto text-sm text-[var(--muted-foreground)]">验证身份后即可查看音色和使用统计。</p>}
        <AdminSensitiveUnlockControl token={token} state={access} onChanged={refresh} />
      </div>
      {unlocked && <VoiceStudioAdminTab />}
    </>
  );
}

/**
 * 智音工坊后台入口 — 原生管理面板
 * 直接接入主站 admin/voices API，不使用 iframe
 */
export default function VoiceStudioAdminPage() {
  const { state } = useApp();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const token = hydrated ? state.auth.token || safeGetItem(STORAGE_KEYS.AUTH_TOKEN) : null;
  const isAdmin = state.auth.isAuthenticated && state.auth.user?.role === 'admin';
  const isRestoringSession = hydrated && !state.auth.isAuthenticated && Boolean(token);

  if (!hydrated || isRestoringSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6 text-center">
        <div aria-live="polite" role="status" className="max-w-md rounded-xl border border-[var(--border)] bg-[var(--card)] p-8">
          <Settings className="mx-auto mb-4 h-8 w-8 animate-pulse text-[var(--muted-foreground)]" />
          <h1 className="text-lg font-semibold text-[var(--foreground)]">正在核验管理员身份</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">正在恢复当前登录状态，请稍候。</p>
        </div>
      </div>
    );
  }

  if (!isAdmin || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6 text-center">
        <div className="max-w-md rounded-xl border border-[var(--border)] bg-[var(--card)] p-8">
          <Settings className="mx-auto mb-4 h-8 w-8 text-[var(--muted-foreground)]" />
          <h1 className="text-lg font-semibold text-[var(--foreground)]">仅管理员可访问智音工坊后台</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">请返回首页并使用管理员账号登录。</p>
          <a className="mt-5 inline-flex rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-[var(--foreground)]" href="/">
            返回首页登录
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden" style={{ background: 'var(--background)' }}>
      <SubPageHeader
        title="智音工坊管理后台"
        subtitle="音色管理 · 数据统计"
        icon={<Settings className="w-5 h-5" />}
        backHref="/admin"
      />

      <main className="flex-1 overflow-y-auto p-6">
        <VerifiedVoicePanel key={state.auth.user?.id} token={token} />
      </main>
    </div>
  );
}

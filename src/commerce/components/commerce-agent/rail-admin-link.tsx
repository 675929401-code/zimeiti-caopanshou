'use client';
import {CommerceRouteLink} from './commerce-route-link';
import { useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';

const REQUIRED = ['agents.view', 'prompts.view', 'models.view'];

/** 侧栏管理入口：仅对拥有带货后台权限的账号显示，普通会员不渲染。 */
export function RailAdminLink({ administratorId }: { administratorId?: string }) {
  const [allowedActorId, setAllowedActorId] = useState<string>();
  useEffect(() => {
    if (!administratorId) return;
    const token = localStorage.getItem('auth_token') || '';
    if (!token) return;
    let cancelled = false;
    fetch('/api/admin/access-control/self', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then(body => {
        if (!cancelled) setAllowedActorId(body && REQUIRED.every(key => body.access?.permissionKeys?.includes(key)) ? administratorId : undefined);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [administratorId]);
  if (!administratorId || allowedActorId !== administratorId) return null;
  return <CommerceRouteLink className="cs-rail-admin" href="/commerce/manage" title="带货管理后台" aria-label="带货管理后台"><Settings2 size={18} /></CommerceRouteLink>;
}

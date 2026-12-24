import { redirect } from 'next/navigation';

// 兼容旧书签。权限校验与敏感操作解锁由管理后台统一处理。
export default function Page() {
  redirect('/admin?tab=workspace-models&project=commerce');
}

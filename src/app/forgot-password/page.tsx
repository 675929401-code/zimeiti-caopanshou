import type { Metadata } from "next";
import { AppRouteShell } from "@/components/app-route-shell";
import { PublicAuthPage } from "@/features/public-auth/public-auth-page";

export const metadata: Metadata = {
  title: "找回密码",
  description: "使用绑定邮箱的验证码恢复账号访问，忘记原密码时可联系平台客服。",
};

export default function ForgotPasswordPage() {
  return (
    <AppRouteShell>
      <PublicAuthPage kind="recover" redirectTo="/profile?tab=password" />
    </AppRouteShell>
  );
}

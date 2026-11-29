import { redirect } from "next/navigation";
import { normalizeAuthRedirect } from "@/features/public-auth/safe-auth-redirect";

/**
 * 普通用户与管理员统一在首页登录抽屉完成登录。
 * /login 仅作为兼容入口，保留 redirect 参数后回到首页并自动打开登录抽屉。
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  const params = await searchParams;
  const redirectTo = normalizeAuthRedirect(params.redirect);
  const query = redirectTo && redirectTo !== "/"
    ? `?login=1&redirect=${encodeURIComponent(redirectTo)}`
    : "?login=1";
  redirect(`/${query}`);
}

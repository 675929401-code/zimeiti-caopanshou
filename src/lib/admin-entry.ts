export const HOME_LOGIN_PATH = "/";
export const HOME_LOGIN_QUERY = "login=1";

/**
 * 统一登录入口：所有账号（含管理员）都从首页登录抽屉登录。
 * 管理员登录成功后，前端会依据 redirect 参数回到 /admin。
 */
export function buildHomeLoginPath(destination: string = "/admin"): string {
  const safe = safeAdminRedirect(destination);
  return `${HOME_LOGIN_PATH}?${HOME_LOGIN_QUERY}&redirect=${encodeURIComponent(safe)}`;
}

export function safeAdminRedirect(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.startsWith("/admin")) return "/admin";
  if (candidate === "/admin/login" || candidate.startsWith("/admin/login?") || candidate.startsWith("/admin/login/")) return "/admin";
  if (candidate === "/admin/superzhujunguo" || candidate.startsWith("/admin/superzhujunguo?") || candidate.startsWith("/admin/superzhujunguo/")) return "/admin";
  return candidate;
}

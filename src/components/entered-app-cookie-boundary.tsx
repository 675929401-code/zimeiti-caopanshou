import { cookies } from "next/headers";
import { EnteredAppCookieProvider } from "@/components/entered-app-cookie";

/**
 * 只有服务端才知道首帧该输出什么：带 entered_app cookie 的访客（登录后回访）
 * 不应再输出 landing 的 hero/案例资源。该 cookie 只是界面提示，不承担鉴权。
 */
export async function EnteredAppCookieBoundary({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const initialEntered = store.get("entered_app")?.value === "1";
  return <EnteredAppCookieProvider initialEntered={initialEntered}>{children}</EnteredAppCookieProvider>;
}

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getJwtSecretKey } from "@/lib/auth";
import { isPlatformDisplayHost } from "@/lib/white-label-host";

function signature(data: string) {
  return createHmac("sha256", getJwtSecretKey()).update("white-label-registration.v1\n" + data).digest("base64url");
}
export function registrationLink(host: string, release: string) {
  const source = Buffer.from(JSON.stringify([host, release, Math.floor(Date.now()/1000) + 86400])).toString("base64url");
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(process.env.COZE_SUPABASE_URL ?? "");
  const origin = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || (local ? "http://127.0.0.1:5000" : "https://zyuani8.com");
  const url = new URL("/join", origin);
  if (!isPlatformDisplayHost(url.hostname) || (url.protocol !== "https:" && !(local && url.protocol === "http:" && ["127.0.0.1","localhost"].includes(url.hostname)))) throw Error("平台注册地址无效");
  url.searchParams.set("wl", source + "." + signature(source));
  return url.toString();
}
export function registrationSource(token: unknown): {host:string; release:string} | null {
  if (typeof token !== "string" || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[a-zA-Z0-9_-]{43}$/.test(parts[1]) ||
      !timingSafeEqual(Buffer.from(signature(parts[0])), Buffer.from(parts[1]))) return null;
  try {
    const [host,release,expires] = JSON.parse(Buffer.from(parts[0],"base64url").toString());
    return typeof host === "string" && typeof release === "string" && Number.isSafeInteger(expires) && expires > Date.now()/1000 ? {host,release} : null;
  } catch { return null; }
}

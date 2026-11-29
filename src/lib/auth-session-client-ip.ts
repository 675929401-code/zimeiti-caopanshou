import { getClientIP } from "@/lib/server/auth-request-network";

export function getAuthSessionClientIP(request: Request): string | null {
  const trusted = getClientIP(request).trim().toLowerCase();
  if (trusted && trusted !== "unknown") return trusted;
  return null;
}

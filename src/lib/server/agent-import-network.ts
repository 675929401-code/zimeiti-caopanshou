import "server-only";
import { safeFetch } from "@/lib/safe-fetch";

export async function fetchAgentImportJson<T>(url: string, token: string, signal?: AbortSignal): Promise<T> {
  const origin = new URL(url).origin;
  const result = await safeFetch(url, {
    authorization: { origin, value: `Bearer ${token}` },
    networkPolicy: "system-dns-pinned",
    maxRedirects: 0,
    allowedPorts: [443],
    allowedContentTypes: ["application/json"],
    maxBytes: 2 * 1024 * 1024,
    timeoutMs: 12_000,
    signal,
  });
  return JSON.parse(result.buffer.toString("utf8")) as T;
}

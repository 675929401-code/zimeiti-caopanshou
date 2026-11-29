import { authorizationHeader, proxyJson } from "@/lib/platform-bridge";

export async function GET(request: Request) {
  const source = new URL(request.url);
  const params = new URLSearchParams();
  for (const key of ["taskId", "modelId"] as const) {
    const value = source.searchParams.get(key);
    if (value !== null) params.set(key, value);
  }
  // The account-owned task row is the source for every provider lookup.
  return proxyJson(`/api/video/status?${params.toString()}`, {
    headers: authorizationHeader(request),
  });
}


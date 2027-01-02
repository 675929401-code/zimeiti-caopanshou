"use client";

const CLIENT_ERROR_ENDPOINT = "/api/client-error-report";
const MIN_REPORT_INTERVAL_MS = 30_000;
const DIGEST_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;

let lastReportAt = 0;
let lastReference: Promise<string | null> | undefined;

/**
 * Send only a bounded framework digest to the isolated client telemetry sink.
 * The helper deliberately cannot accept Error objects or arbitrary metadata.
 */
export function reportClientRenderError(rawDigest?: string): Promise<string | null> {
  if (typeof window === "undefined") return Promise.resolve(null);

  const now = Date.now();
  if (lastReference && now - lastReportAt < MIN_REPORT_INTERVAL_MS) return lastReference;
  lastReportAt = now;

  const digest = rawDigest && DIGEST_PATTERN.test(rawDigest) ? rawDigest : undefined;
  const payload = digest
    ? { source: "app_error_boundary", kind: "render_error", digest }
    : { source: "app_error_boundary", kind: "render_error" };

  lastReference = fetch(CLIENT_ERROR_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, surface: window.location.pathname === "/admin" ? "admin" : "user" }),
    cache: "no-store",
    credentials: "omit",
    keepalive: true,
    referrerPolicy: "no-referrer",
  }).then(async response => {
    if (!response.ok) return null;
    const id = (await response.json()).faultId;
    return typeof id === "string" && /^[a-f0-9-]{36}$/iu.test(id) ? id : null;
  }).catch(() => null);
  return lastReference;
}

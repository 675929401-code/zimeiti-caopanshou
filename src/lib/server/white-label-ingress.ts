import "server-only";

import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import type { TLSSocket } from "node:tls";
import { normalizeDomainClaim } from "@/lib/domain-tls-brand-release-control-plane";
import type { WhiteLabelProfileSummary } from "./white-label-profile";

export function whiteLabelIngressTarget() {
  try {
    // Only the operator's explicit gateway configuration can be used as a
    // network destination; neither customer DNS nor a form field selects it.
    return normalizeDomainClaim(process.env.WHITE_LABEL_CNAME_TARGET).asciiHostname;
  } catch {
    return null;
  }
}

function checkGateway(target: string, hostname: string, revisionId: string) {
  return new Promise<{ https: "passed" | "failed"; certificateExpiresAt: string | null; code: string }>((resolve) => {
    let certificateExpiresAt: string | null = null;
    const connection = request({
      hostname: target,
      servername: hostname,
      path: "/",
      port: 443,
      method: "GET",
      agent: false,
      rejectUnauthorized: true,
      headers: { Host: hostname, Accept: "text/html", "Cache-Control": "no-cache" },
    }, (response) => {
      const certificate = (response.socket as TLSSocket).getPeerCertificate();
      const expiry = Date.parse(certificate.valid_to || "");
      certificateExpiresAt = Number.isFinite(expiry) ? new Date(expiry).toISOString() : null;
      if (response.statusCode !== 200 || !String(response.headers["content-type"]).toLowerCase().startsWith("text/html")) {
        response.destroy();
        resolve({ https: "failed", certificateExpiresAt, code: "GATEWAY_RESPONSE_INVALID" });
        return;
      }
      const limit = 96 * 1024;
      let opening = "";
      let bytes = 0;
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        opening += chunk.slice(0, limit - bytes);
        bytes += Buffer.byteLength(chunk);
        if (certificateExpiresAt &&
            opening.includes('data-display-brand-scope="white_label"') &&
            opening.includes('data-display-brand-hostname="' + hostname + '"') &&
            opening.includes('data-brand-revision="' + revisionId + '"') &&
            opening.includes('<main class="wl-public-site"')) {
          resolve({ https: "passed", certificateExpiresAt, code: "ACCESS_VERIFIED" });
          response.destroy();
        } else if (bytes >= limit) {
          resolve({ https: "failed", certificateExpiresAt, code: "GATEWAY_BRAND_MISMATCH" });
          response.destroy();
        }
      });
      response.on("error", () => resolve({ https: "failed", certificateExpiresAt, code: "GATEWAY_RESPONSE_INVALID" }));
      response.on("end", () => resolve({ https: "failed", certificateExpiresAt, code: "GATEWAY_BRAND_MISMATCH" }));
    });
    const timer = setTimeout(() => connection.destroy(), 6500);
    connection.on("close", () => {
      clearTimeout(timer);
      resolve({ https: "failed", certificateExpiresAt, code: "GATEWAY_UNREACHABLE" });
    });
    connection.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({
        https: "failed", certificateExpiresAt,
        code: /CERT|TLS|SSL/u.test(error.code || "") ? "GATEWAY_CERTIFICATE_INVALID" : "GATEWAY_UNREACHABLE",
      });
    });
    connection.end();
  });
}

export async function checkWhiteLabelIngress(profile: Pick<WhiteLabelProfileSummary,
  "hostname" | "expectedTxtName" | "expectedTxtValue" | "publishedReleaseId" | "paused"
>) {
  const target = whiteLabelIngressTarget();
  const result = {
    hostname: profile.hostname,
    publishedReleaseId: profile.publishedReleaseId,
    checkedAt: new Date().toISOString(),
    ownership: "pending" as "pending" | "passed" | "failed",
    routing: "pending" as "pending" | "passed" | "failed",
    https: "pending" as "pending" | "passed" | "failed",
    certificateExpiresAt: null as string | null,
    code: "GATEWAY_TARGET_NOT_CONFIGURED",
  };
  if (!target || target === profile.hostname) return result;

  const resolver = new Resolver({ timeout: 2200, tries: 2 });
  const [verification, aliases] = await Promise.allSettled([
    resolver.resolveTxt(profile.expectedTxtName),
    resolver.resolveCname(profile.hostname),
  ]);
  const expected = "zimeiti-verification=" + profile.expectedTxtValue;
  const ownerVerified = verification.status === "fulfilled" && verification.value.some(
    fragments => fragments.join("").trim() === expected || fragments.join("").trim() === profile.expectedTxtValue,
  );
  const routed = aliases.status === "fulfilled" && aliases.value.some(
    value => value.toLowerCase().replace(/\.$/u, "") === target,
  );
  result.ownership = ownerVerified ? "passed" : "failed";
  result.routing = routed ? "passed" : "failed";
  if (!ownerVerified || !routed) return { ...result, code: !ownerVerified ? "DNS_OWNERSHIP_MISMATCH" : "DNS_ROUTE_MISMATCH" };
  if (profile.paused) return { ...result, code: "PUBLIC_SITE_PAUSED" };
  if (!profile.publishedReleaseId) return { ...result, code: "PUBLISH_BRAND_FIRST" };
  return { ...result, ...await checkGateway(target, profile.hostname, profile.publishedReleaseId) };
}

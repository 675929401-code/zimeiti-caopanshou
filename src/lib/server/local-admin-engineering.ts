import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getTokenFromHeaders } from "@/lib/auth";
import { configurationSourceStatus } from "@/storage/database/configuration-source";
import type { AdminAccessSnapshot } from "./admin-governance-authority";

const localOrigin = "http://127.0.0.1:5000";
const prefix = "eng1.";

function localPreview(request: NextRequest) {
  if (process.env.LOCAL_ACCEPTANCE_PREVIEW !== "true" || request.headers.get("host") !== "127.0.0.1:5000") return false;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== localOrigin) || (site && site !== "same-origin" && site !== "none")) return false;
  try {
    const storage = configurationSourceStatus();
    return storage.configuration === "local-acceptance" && storage.businessData === "local";
  } catch {
    return false;
  }
}

export function localSuperAdmin(request: NextRequest, access: AdminAccessSnapshot) {
  return access.adminLevel === "super_admin" && access.integrityValid && access.profileActive
    && access.authorityStatus === "ready" && localPreview(request);
}

// The entire signed value is hashed by the normal step-up session RPC. Changing
// or stripping the tag cannot turn an engineering cookie into a short session.
export function engineeringSessionToken(nonce: string, login: string) {
  const binding = createHmac("sha256", login).update(prefix + nonce).digest("base64url");
  return prefix + nonce + "." + binding;
}

export function isEngineeringSession(value: string) {
  return value.startsWith(prefix);
}

export function verifiedStepUpToken(request: NextRequest, value: string) {
  if (!isEngineeringSession(value)) return value;
  const login = getTokenFromHeaders(request.headers);
  if (!login || !/^eng1\.[\w-]{43}\.[\w-]{43}$/u.test(value) || !localPreview(request)) return "";
  const expected = engineeringSessionToken(value.split(".")[1], login);
  return timingSafeEqual(Buffer.from(value), Buffer.from(expected)) ? value : "";
}

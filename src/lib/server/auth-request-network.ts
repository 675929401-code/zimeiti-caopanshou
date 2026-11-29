import { channel } from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getJwtSecretKey } from "@/lib/auth";

const observationHeader = "x-auth-observed-network";
const authPaths = new Set(["/api/auth/login", "/api/bridge/auth/login", "/api/auth/login-email", "/api/auth/register"]);
type NetworkSource = "direct" | "proxy" | "loopback";
type Observation = { address: string; source: NetworkSource };

export function canonicalAddress(raw: string | null | undefined): string | null {
  if (!raw || !isIP(raw) || raw.includes("%")) return null;
  if (isIP(raw) === 4) return raw;
  const address = new URL("http://[" + raw + "]/").hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(address);
  if (!mapped) return address;
  return mapped.slice(1).flatMap(word => {
    const n = parseInt(word, 16);
    return [n >> 8, n & 255];
  }).join(".");
}

function internal(address: string) {
  if (address.includes(":")) return address === "::" || address === "::1" || /^(?:f[cd]|fe[89ab]|ff)/i.test(address);
  const [a,b] = address.split(".").map(Number);
  return !a || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

function observe(req: IncomingMessage): Observation | null {
  const peer = canonicalAddress(req.socket.remoteAddress);
  if (!peer) return null;
  const proxies = (process.env.REGISTRATION_TRUSTED_PROXY_IPS || "").split(",").map(v => canonicalAddress(v.trim()));
  if (proxies.includes(peer)) {
    // The allowlisted final ingress overwrites this field using its verified client connection.
    const raw = req.headers["x-real-ip"];
    const address = typeof raw === "string" ? canonicalAddress(raw.trim()) : null;
    return address && !internal(address) ? {address, source:"proxy"} : null;
  }
  if (req.headers["x-real-ip"] || req.headers.forwarded || req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]) return null;
  if (!internal(peer)) return {address:peer,source:"direct"};
  const loopback = (peer === "127.0.0.1" || peer === "::1") &&
    /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host || "") &&
    /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(process.env.COZE_SUPABASE_URL || "");
  return loopback ? {address:peer,source:"loopback"} : null;
}

function signature(value: string) {
  return createHmac("sha256",getJwtSecretKey()).update("auth-network/v2:"+value).digest("hex");
}

export function installAuthNetworkObserver() {
  const state = globalThis as typeof globalThis & {__authNetworkObserver?:boolean};
  if (state.__authNetworkObserver) return;
  state.__authNetworkObserver = true;
  channel("http.server.request.start").subscribe(message => {
    const req = (message as {request:IncomingMessage}).request;
    delete req.headers[observationHeader];
    const path = req.url?.split("?")[0].replace(/\/$/,"");
    if (req.method !== "POST" || !path || !authPaths.has(path)) return;
    const observation = observe(req);
    if (!observation) return;
    try {
      const value = [Date.now(),observation.source,observation.address].join("|");
      req.headers[observationHeader] = value+"|"+signature(value);
    } catch { /* Without a signing key the address remains unverified. */ }
  });
}

export function readAuthNetwork(request:Request): Observation | null {
  const [stamp,source,address,proof,...extra] = (request.headers.get(observationHeader) || "").split("|");
  if (extra.length || !/^\d{13}$/.test(stamp) || Math.abs(Date.now()-Number(stamp)) > 120000 ||
      (source !== "direct" && source !== "proxy" && source !== "loopback") || !canonicalAddress(address) || !/^[0-9a-f]{64}$/.test(proof || "")) return null;
  const expected = signature([stamp,source,address].join("|"));
  return timingSafeEqual(Buffer.from(expected),Buffer.from(proof)) ? {address,source} : null;
}

export function getClientIP(request:Request):string {
  return readAuthNetwork(request)?.address || "unknown";
}

import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { requireServerSecret } from "@/lib/server-secrets";
import type { VideoGenerateParams } from "@/lib/video-adapter";

export function isLocalVideoWorker() {
  if (process.env.LOCAL_ACCEPTANCE_PREVIEW !== "true") return false;
  try { return new URL(process.env.COZE_SUPABASE_URL || "").hostname === "127.0.0.1"; }
  catch { return false; }
}

// Outside the local preview the web server and the dedicated worker are
// enabled together only after the migration has been installed.
export function workspaceVideoEnabled() {
  return isLocalVideoWorker() || process.env.WORKSPACE_VIDEO_QUEUE === "1";
}

type Identity = { taskIdInternal: string; userId: string; requestFingerprint: string };
type Inputs = {
  params: Omit<VideoGenerateParams, "inputOwnerId" | "onProviderRequest">;
  storyboard: boolean;
};

function keyAndBinding(id: Identity) {
  const binding = Buffer.from(JSON.stringify([id.taskIdInternal, id.userId, id.requestFingerprint]));
  const key = Buffer.from(hkdfSync("sha256", requireServerSecret("JWT_SECRET"),
    "workspace-video-queue.v1", binding, 32));
  return { key, binding };
}

// Persist only the prepared adapter parameters, never request headers, cookies,
// the full model row or the resolved provider key. Signed inputs stay sealed.
export function sealWorkspaceVideo(id: Identity, inputs: Inputs) {
  const { key, binding } = keyAndBinding(id);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(binding);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(inputs), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function openWorkspaceVideo(id: Identity, payload: string): Inputs {
  const { key, binding } = keyAndBinding(id);
  const bytes = Buffer.from(payload, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAAD(binding);
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
}

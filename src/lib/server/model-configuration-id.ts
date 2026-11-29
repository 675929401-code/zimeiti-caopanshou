import { createHash } from "node:crypto";

export function modelConfigurationId(modelKey: string): string {
  return `cfg_${createHash("sha256").update(`credential-health:v1:${modelKey}`).digest("hex").slice(0, 12)}`;
}

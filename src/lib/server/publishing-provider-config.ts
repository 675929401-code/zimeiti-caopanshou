import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { readServerOnlySecretFile, createDefaultServerSecretFilePolicy } from "@/lib/server-secret";
import { NATIVE_OFFICIAL_API_PLATFORMS } from "@/lib/publishing-native";
import type { PublishingProviderEnvironment } from "@/lib/publishing-regions";
export { providerEnvironmentForPlatform, type PublishingProviderEnvironment } from "@/lib/publishing-regions";

/** Directory fallback only. No remote availability, connection or execution is inferred. */
export function readStaticPublishingPlatformCatalog() {
  return NATIVE_OFFICIAL_API_PLATFORMS.map(item => ({
    platform: item.platform, displayName: { "zh-CN": item.name, "en-US": item.name },
    logoUrl: "", status: "unavailable", authType: item.platform === "xhs" || item.platform === "wxSph" ? "plugin" : item.platform === "douyin" ? "qrcode" : "oauth2",
    editor: "none", contentLimits: {}, mediaRules: {}, topic: { supported: false },
    capabilities: { auth: {}, publish: { supported: false }, analytics: {}, engagement: {}, work: {}, browse: {}, webhook: {} }, optionSchema: { type: "object", additionalProperties: false },
    authInstructions: { "zh-CN": "目录已保留；请管理员配置连接并核验平台能力后授权。", "en-US": "Directory only. Configure and verify the connection before authorizing." },
  }));
}

export const PUBLISHING_OFFICIAL_LINKS = {
  domesticKeys: "https://aitoearn.cn/zh-CN/developer/api-keys",
  internationalKeys: "https://aitoearn.ai/developer/api-keys",
  keyGuide: "https://docs.aitoearn.ai/zh/use/api-key",
  publishingGuide: "https://docs.aitoearn.ai/zh/use/publish-flow",
  pricing: "https://aitoearn.ai/pricing#pricing-table-social-publishing",
} as const;
const localCredentialCache = new Map<string, { signature: string; key: string; until: number }>();
function valid(value: string): string { if (value.length < 8 || value.length > 8192 || /[\r\n\u0000]/.test(value)) throw new Error("PUBLISHING_CREDENTIAL_INVALID"); return value; }

/** Registered DPAPI staging only. Never searches arbitrary files or exports a credential. */
function localCredentialFile(environment: string) {
  if (process.platform !== "win32") return undefined;
  // The standalone server changes cwd to .next/standalone. The approved local
  // launcher already supplies the exact source root; it is never an HTTP input.
  const sourceRoot = process.env.LOCAL_ACCEPTANCE_SOURCE_ROOT?.trim() || process.cwd();
  if (!path.isAbsolute(sourceRoot)) return undefined;
  const root = path.resolve(sourceRoot, "../../..");
  if (!fs.existsSync(path.join(root, "99_系统协议", "凭据速查.txt"))) return undefined;
  const directory = path.join(root, "运行数据", "自媒体操盘手", "controlled-credentials", "infisical", "staging");
  if (!fs.existsSync(directory)) return undefined;
  const matches = fs.readdirSync(directory).filter(name => /^[a-f0-9]{32}\.metadata\.json$/.test(name)).flatMap(name => {
    try { const metadata = JSON.parse(fs.readFileSync(path.join(directory, name), "utf8").replace(/^\uFEFF/, "")); return metadata.sourceId === "windows-controlled-credentials" && metadata.environment === "development" && metadata.logicalName === `aitoearn-${environment}-api-key` && `${metadata.stageId}.metadata.json` === name ? [metadata.stageId as string] : []; } catch { return []; }
  });
  if (matches.length > 1) throw new Error("PUBLISHING_CREDENTIAL_AMBIGUOUS");
  if (matches.length !== 1) return undefined;
  const file = path.join(directory, `${matches[0]}.dpapi.txt`);
  if (!fs.existsSync(file)) return undefined;
  const signature = `${file}:${fs.statSync(file).mtimeMs}`;
  return { file, signature };
}

const localReadCommand = "$ErrorActionPreference='Stop'; Import-Module (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop; $s=ConvertTo-SecureString ([IO.File]::ReadAllText($env:PUBLISHING_DPAPI_PATH).Trim()); $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try{[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))}finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p);$s.Dispose()}";
function localReadOptions(file: string) {
  return {
    encoding: "utf8" as const, env: { ...process.env, PUBLISHING_DPAPI_PATH: file },
    windowsHide: true, timeout: 10000,
  };
}
function cachedKey(environment: string, signature: string) {
  const cached = localCredentialCache.get(environment);
  return cached?.signature === signature && cached.until > Date.now() ? cached.key : undefined;
}
function rememberKey(environment: string, signature: string, output: string) {
  const key = valid(output.trim());
  localCredentialCache.set(environment, { signature, key, until: Date.now() + 60000 });
  return key;
}
function localCredential(environment: string) {
  const ref = localCredentialFile(environment);
  if (!ref) return undefined;
  return cachedKey(environment, ref.signature) ?? rememberKey(environment, ref.signature,
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", localReadCommand],
      { ...localReadOptions(ref.file), stdio: ["ignore", "pipe", "pipe"] }));
}

// Directory and account requests arrive together. Share the in-flight read only
// for the same registered file revision. Never cache a failed or rotated key.
const pendingLocalKeys = new Map<string, Promise<string>>();
async function localCredentialAsync(environment: string) {
  const ref = localCredentialFile(environment);
  if (!ref) return undefined;
  const { signature, file } = ref;
  const cached = cachedKey(environment, signature);
  if (cached) return cached;
  const pending = pendingLocalKeys.get(signature);
  if (pending) return pending;
  const read = new Promise<string>((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", localReadCommand],
      localReadOptions(file), (error, stdout) => {
        if (error) reject(new Error("PUBLISHING_CREDENTIAL_UNAVAILABLE"));
        else resolve(stdout);
      });
  }).then(output => {
    if (localCredentialFile(environment)?.signature !== signature) throw new Error("PUBLISHING_CREDENTIAL_CHANGED");
    return rememberKey(environment, signature, output);
  }).finally(() => pendingLocalKeys.delete(signature));
  pendingLocalKeys.set(signature, read);
  return read;
}

function providerSource(requestedEnvironment?: PublishingProviderEnvironment) {
  const defaultEnvironment = process.env.PUBLISHING_AITO_ENVIRONMENT === "international" ? "international" : "domestic";
  const environment = requestedEnvironment ?? defaultEnvironment;
  const dedicatedFile = environment === "international" ? process.env.PUBLISHING_AITO_INTERNATIONAL_API_KEY_FILE?.trim() : undefined;
  const dedicatedKey = environment === "international" ? process.env.PUBLISHING_AITO_INTERNATIONAL_API_KEY?.trim() : undefined;
  const useDefault = !dedicatedFile && !dedicatedKey && environment === defaultEnvironment;
  const file = dedicatedFile || (useDefault ? process.env.PUBLISHING_AITO_API_KEY_FILE?.trim() : undefined);
  const environmentKey = dedicatedKey || (useDefault ? process.env.PUBLISHING_AITO_API_KEY?.trim() : undefined);
  return { environment, file, environmentKey };
}

function providerResult(environment: PublishingProviderEnvironment, apiKey: string | undefined,
  credentialSource: "environment" | "secret_file" | "dpapi" | "missing", error?: unknown) {
  const credentialIssue = !error ? null : error instanceof Error && error.message === "PUBLISHING_CREDENTIAL_AMBIGUOUS"
    ? "ambiguous" as const : "unavailable" as const;
  return { environment, apiKey, credentialSource, credentialIssue, configured: Boolean(apiKey), namespace: `${environment}:${apiKey ? createHash("sha256").update(`aitoearn:${apiKey}`).digest("hex").slice(0, 24) : "unconfigured"}` };
}

export function readPublishingProviderConfiguration(requestedEnvironment?: PublishingProviderEnvironment) {
  const { environment, file, environmentKey } = providerSource(requestedEnvironment);
  try {
    if (file) {
      const key = valid(readServerOnlySecretFile({ filePath: file, errorLabel: "PUBLISHING_AITO_SECRET", policy: createDefaultServerSecretFilePolicy(process.platform) }).trim());
      return providerResult(environment, key, "secret_file");
    }
    if (environmentKey) return providerResult(environment, valid(environmentKey), "environment");
    const key = localCredential(environment);
    return providerResult(environment, key, key ? "dpapi" : "missing");
  } catch (error) {
    return providerResult(environment, undefined, file ? "secret_file" : environmentKey ? "environment" : "missing", error);
  }
}

export async function readPublishingProviderConfigurationAsync(requestedEnvironment?: PublishingProviderEnvironment) {
  const { environment, file, environmentKey } = providerSource(requestedEnvironment);
  if (file || environmentKey || process.platform !== "win32") return readPublishingProviderConfiguration(environment);
  try {
    const key = await localCredentialAsync(environment);
    return providerResult(environment, key, key ? "dpapi" : "missing");
  } catch (error) {
    return providerResult(environment, undefined, "missing", error);
  }
}

export async function readPublishingProviderConfigurationsAsync() {
  const [domestic, international] = await Promise.all([
    readPublishingProviderConfigurationAsync("domestic"),
    readPublishingProviderConfigurationAsync("international"),
  ]);
  return { domestic, international } as const;
}

export function readPublishingProviderConfigurations() {
  return {
    domestic: readPublishingProviderConfiguration("domestic"),
    international: readPublishingProviderConfiguration("international"),
  } as const;
}

export function readPublishingProviderConfigurationForNamespace(namespace: string) {
  const candidate = activePublishingProviderForNamespace(namespace);
  return candidate ?? readPublishingProviderConfiguration("domestic");
}

export function activePublishingProviderForNamespace(namespace: string) {
  const environment = namespace.startsWith("international:") ? "international" : "domestic";
  const candidate = readPublishingProviderConfiguration(environment);
  return candidate.configured && candidate.namespace === namespace ? candidate : undefined;
}

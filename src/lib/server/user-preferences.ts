import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 用户偏好的唯一服务端读写入口。
 *
 * 存储：生产库现有 platform_settings（键值表，部署只替换 release 目录与指针，
 * 不会触碰本表；客户端 RLS 拒绝访问，只有服务端 service role 可读写）。
 * 使用确定性主键 id，避免依赖 setting_key 唯一约束；同一用户同一智能体同一
 * 偏好永远只有一行，升级/重启/换设备都不丢。
 *
 * 规则（与用户确认过的设计一致）：
 * 1. 没有行 = 跟随默认（管理员改了默认，未选择过的用户自动跟随）
 * 2. 有行 = 用户显式选择（管理员再改默认也不影响）
 * 3. 「恢复默认」= 删除该行，而不是写入默认值
 * 4. 智能体/功能下线不删除偏好，只让它进入 dormant（查询时按目标是否存在判定）
 */

export type PreferenceScope = "agent" | "feature" | "ui";
export type PreferenceSourceKind = "user" | "agent_default" | "global_default";

type PreferenceKeyDefinition = {
  scope: PreferenceScope;
  validate: (value: unknown) => boolean;
};

const PREFERENCE_KEYS: Readonly<Record<string, PreferenceKeyDefinition>> = Object.freeze({
  deep_thinking: {
    scope: "agent",
    validate: (value) => typeof value === "boolean",
  },
});

export const CURRENT_PREFERENCE_SCHEMA_VERSION = 1;

export function isSupportedPreferenceKey(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(PREFERENCE_KEYS, key);
}

export function validatePreferenceValue(key: string, value: unknown): boolean {
  const definition = PREFERENCE_KEYS[key];
  return Boolean(definition) && definition.validate(value);
}

export function expectedScopeForKey(key: string): PreferenceScope | null {
  return PREFERENCE_KEYS[key]?.scope ?? null;
}

type SettingsRow = { id: string; setting_key: string; setting_value: string | null; updated_at?: string | null };

type SettingsDatabase = {
  public: {
    Tables: {
      platform_settings: {
        Row: SettingsRow;
        Insert: { id: string; setting_key: string; setting_value: string; updated_at?: string };
        Update: Partial<SettingsRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};

export type PreferencesClient = SupabaseClient<SettingsDatabase>;

export function asPreferencesClient(client: unknown): PreferencesClient {
  return client as PreferencesClient;
}

export class PreferenceValidationError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "PreferenceValidationError";
  }
}

function assertIdentity(userId: string, scope: string, targetId: string, key: string) {
  if (!userId || userId.length > 64) throw new PreferenceValidationError("PREFERENCE_USER_INVALID");
  if (scope !== "agent" && scope !== "feature" && scope !== "ui") throw new PreferenceValidationError("PREFERENCE_SCOPE_INVALID");
  if (!targetId || targetId.length > 128 || /[\r\n\0]/.test(targetId)) throw new PreferenceValidationError("PREFERENCE_TARGET_INVALID");
  if (!isSupportedPreferenceKey(key)) throw new PreferenceValidationError("PREFERENCE_KEY_UNSUPPORTED");
  if (expectedScopeForKey(key) !== scope) throw new PreferenceValidationError("PREFERENCE_SCOPE_MISMATCH");
}

/** 确定性存储键：一个用户 × 一个目标 × 一个偏好 只对应一行。 */
function storageIdentity(input: { userId: string; scope: PreferenceScope; targetId: string; key: string }) {
  // platform_settings.id 是 varchar(36)，这里固定用 32 位摘要；包含 userId 保证跨用户不冲突。
  const digest = createHash("sha256").update(`${input.userId}|${input.scope}|${input.targetId}|${input.key}`).digest("hex").slice(0, 32);
  return {
    id: digest,
    settingKey: `user_preference.v1.${input.userId}.${input.scope}.${input.targetId}.${input.key}`,
  };
}

type StoredPreference = { value: unknown; schemaVersion: number; updatedAt: string };

function decodeStored(raw: string | null | undefined): StoredPreference | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { value?: unknown; schemaVersion?: number; updatedAt?: string };
    if (!Object.prototype.hasOwnProperty.call(parsed, "value")) return null;
    const schemaVersion = Number(parsed.schemaVersion || 0);
    if (schemaVersion !== CURRENT_PREFERENCE_SCHEMA_VERSION) return null;
    return { value: parsed.value, schemaVersion, updatedAt: String(parsed.updatedAt || "") };
  } catch {
    return null;
  }
}

/** 读取显式偏好；没有行或版本不兼容都返回 null（= 跟随默认）。 */
export async function readStoredPreference(
  client: PreferencesClient,
  input: { userId: string; scope: PreferenceScope; targetId: string; key: string },
): Promise<StoredPreference | null> {
  assertIdentity(input.userId, input.scope, input.targetId, input.key);
  const { id } = storageIdentity(input);
  const { data, error } = await client
    .from("platform_settings")
    .select("id, setting_key, setting_value")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("PREFERENCE_READ_FAILED");
  return decodeStored((data as SettingsRow | null)?.setting_value);
}

/** 写入显式偏好。 */
export async function writeStoredPreference(
  client: PreferencesClient,
  input: { userId: string; scope: PreferenceScope; targetId: string; key: string; value: unknown },
): Promise<StoredPreference> {
  assertIdentity(input.userId, input.scope, input.targetId, input.key);
  if (!validatePreferenceValue(input.key, input.value)) throw new PreferenceValidationError("PREFERENCE_VALUE_INVALID");
  const { id, settingKey } = storageIdentity(input);
  const updatedAt = new Date().toISOString();
  const encoded = JSON.stringify({ value: input.value, schemaVersion: CURRENT_PREFERENCE_SCHEMA_VERSION, updatedAt });
  const { error } = await client
    .from("platform_settings")
    .upsert({ id, setting_key: settingKey, setting_value: encoded, updated_at: updatedAt }, { onConflict: "id" });
  if (error) throw new Error("PREFERENCE_WRITE_FAILED");
  return { value: input.value, schemaVersion: CURRENT_PREFERENCE_SCHEMA_VERSION, updatedAt };
}

/** 恢复默认：删除显式偏好（不是写入默认值）。 */
export async function resetStoredPreference(
  client: PreferencesClient,
  input: { userId: string; scope: PreferenceScope; targetId: string; key: string },
): Promise<void> {
  assertIdentity(input.userId, input.scope, input.targetId, input.key);
  const { id } = storageIdentity(input);
  const { error } = await client.from("platform_settings").delete().eq("id", id);
  if (error) throw new Error("PREFERENCE_RESET_FAILED");
}

export type ResolvedPreference<T> = {
  value: T;
  source: PreferenceSourceKind;
  stored: boolean;
};

/**
 * 解析智能体级偏好：用户偏好 > 智能体默认 > 全局默认。
 * 读失败时返回默认值并标记降级，绝不阻塞聊天。
 */
export async function resolveAgentBooleanPreference(
  client: PreferencesClient,
  input: {
    userId: string;
    agentId: string;
    key: string;
    agentDefault: boolean;
    globalDefault: boolean;
  },
): Promise<ResolvedPreference<boolean>> {
  try {
    const stored = await readStoredPreference(client, {
      userId: input.userId,
      scope: "agent",
      targetId: input.agentId,
      key: input.key,
    });
    if (stored && typeof stored.value === "boolean") {
      return { value: stored.value, source: "user", stored: true };
    }
  } catch {
    // 读取失败按默认值继续，不阻塞会话。
  }
  return input.agentDefault
    ? { value: true, source: "agent_default", stored: false }
    : { value: input.globalDefault, source: "global_default", stored: false };
}

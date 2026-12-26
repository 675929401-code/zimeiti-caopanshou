import { parsePlatformSettingPatch } from "@/lib/platform-settings-contract";

// The baseline describes the submitted version only. A user may keep editing
// during a save, including entering a replacement secret before the reply.
export function verifiedSettingsPatch<T extends object>(
  submitted: Record<string, string>, secrets: ReadonlySet<keyof T>, verified: ReadonlySet<string>,
): Partial<T> {
  const normalized = parsePlatformSettingPatch(submitted, "admin").values;
  const result: Record<string, string | boolean> = {};
  for (const [field, value] of Object.entries(normalized)) {
    if (secrets.has(field as keyof T)) {
      result[field] = "";
      if (verified.has(field)) result[field + "_configured"] = true;
    } else if (verified.has(field)) {
      result[field] = value;
    }
  }
  return result as Partial<T>;
}

export function mergeSettingsReply<T extends object>(current: T, saved: Partial<T>, newer: Set<keyof T>): T {
  const result = { ...current };
  for (const key of Object.keys(saved) as Array<keyof T>) {
    if (!newer.has(key)) result[key] = saved[key] as T[keyof T];
  }
  return result;
}

export function editedSince<T extends object>(atStart: Map<keyof T, number>, latest: Map<keyof T, number>) {
  const newer = new Set<keyof T>();
  for (const [field, revision] of latest) {
    if (revision !== atStart.get(field)) newer.add(field);
  }
  return newer;
}

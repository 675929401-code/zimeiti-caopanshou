import "server-only";

type Check = () => Promise<unknown>;
export const STORYBOARD_STORAGE_PROBE_KEY = "videos/scoped/storyboard-delivery/.storage-readiness";

// Read one byte of a fixed, non-user key. A missing probe object is normal.
// Only an explicit suspension from our storage adapter can refuse a new job.
// Don't infer non-payment from a timeout, access denial, generic 451 or 404.
export function createStoryboardStorageCheck(read: Check, now = Date.now, timeoutMs = 2500) {
  let inFlight: Promise<boolean> | undefined;
  let expiresAt = 0;
  let paused = false;
  return async () => {
    if (now() < expiresAt) return paused;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(read),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("STORAGE_CHECK_TIMEOUT")), timeoutMs); }),
        ]);
        paused = false;
      } catch (error) {
        paused = error instanceof Error && error.message === "COS_ACCOUNT_IN_ARREARS";
      } finally {
        if (timer) clearTimeout(timer);
        expiresAt = now() + 10_000;
        inFlight = undefined;
      }
      return paused;
    })();
    return inFlight;
  };
}

const checkArchive = createStoryboardStorageCheck(async () => {
  const { storageManager } = await import("@/storage/object");
  return storageManager.readRange(STORYBOARD_STORAGE_PROBE_KEY, 0, 0, "tencent_cos");
});

export async function storyboardStorageRefusal(
  input: { storyboard: boolean; existing: boolean; validation: boolean; admin: boolean },
  check = checkArchive,
) {
  if (!input.storyboard || input.existing || input.validation || !await check()) return null;
  return {
    code: "MEDIA_STORAGE_PAUSED",
    error: (input.admin ? "腾讯云 COS 账号欠费，存储服务暂停。" : "平台存储服务暂停，请联系管理员。")
      + "本次未提交，未扣费。请在存储恢复后重试。",
  } as const;
}

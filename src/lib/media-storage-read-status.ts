// Use a small public vocabulary across the asset stream and playback check.
// The owner has already been authorized before calling either one.
export const STORAGE_PAUSED = "平台存储服务暂停。请联系管理员恢复后重读原文件，无需重新生成。";
export const STORAGE_PAUSED_ADMIN = "腾讯云 COS 账号欠费，存储服务暂停。恢复服务后请重读原文件，无需重新生成。";

export function storageReadFailure(error: unknown, admin: boolean) {
  if (!(error instanceof Error) || error.message !== "COS_ACCOUNT_IN_ARREARS") return null;
  return { code: "MEDIA_STORAGE_PAUSED", error: admin ? STORAGE_PAUSED_ADMIN : STORAGE_PAUSED };
}

export async function storageReadNotice(response: Response) {
  if (response.status !== 503 || response.headers.get("x-media-fallback") !== "storage-paused") return "";
  const detail = await response.json().catch(() => null);
  return detail?.code === "MEDIA_STORAGE_PAUSED" && detail?.error === STORAGE_PAUSED_ADMIN ? STORAGE_PAUSED_ADMIN : STORAGE_PAUSED;
}

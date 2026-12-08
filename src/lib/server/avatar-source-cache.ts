// 头像原图字节缓存：头像接口每次请求都回对象存储读取原图（实测 2-6 秒），
// 广场 46 张头像会因此逐个出现。这里按 key 缓存原始字节，命中后跳过存储读取；
// 渲染后的 webp 由 image-rendition 的缓存负责。预算按字节限制，避免长期运行膨胀。

type AvatarSourceEntry = {
  bytes: Uint8Array;
  contentType: string;
  expiresAt: number;
};

const MAX_BYTES = 96 * 1024 * 1024;
const TTL_MS = 6 * 60 * 60 * 1000;

const cacheGlobal = globalThis as typeof globalThis & {
  __avatarSourceCache?: Map<string, AvatarSourceEntry>;
  __avatarSourceCacheBytes?: number;
};

const store = cacheGlobal.__avatarSourceCache || (cacheGlobal.__avatarSourceCache = new Map());
let totalBytes = cacheGlobal.__avatarSourceCacheBytes || 0;

function persistBytes() {
  cacheGlobal.__avatarSourceCacheBytes = totalBytes;
}

export function getAvatarSource(cacheKey: string): AvatarSourceEntry | null {
  const entry = store.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    store.delete(cacheKey);
    totalBytes -= entry.bytes.byteLength;
    persistBytes();
    return null;
  }
  // 刷新 LRU 顺序：Map 插入序，删除后重插，最旧的永远在最前。
  store.delete(cacheKey);
  store.set(cacheKey, entry);
  return entry;
}

export function setAvatarSource(cacheKey: string, bytes: Uint8Array, contentType: string) {
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES / 2) return;
  const previous = store.get(cacheKey);
  if (previous) {
    totalBytes -= previous.bytes.byteLength;
    store.delete(cacheKey);
  }
  store.set(cacheKey, { bytes, contentType, expiresAt: Date.now() + TTL_MS });
  totalBytes += bytes.byteLength;
  while (totalBytes > MAX_BYTES && store.size > 0) {
    const oldestKey = store.keys().next().value as string | undefined;
    if (oldestKey === undefined) break;
    const oldest = store.get(oldestKey);
    store.delete(oldestKey);
    if (oldest) totalBytes -= oldest.bytes.byteLength;
  }
  persistBytes();
}

export function avatarSourceCacheStats() {
  return { entries: store.size, bytes: totalBytes };
}

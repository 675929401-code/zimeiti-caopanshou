import { readImageDownloadBlob } from "@/lib/generated-image-download";
import { storageReadNotice } from "./media-storage-read-status";
import { requestMediaHistoryVideoUrl } from "@/lib/media-history-video-preview";
import { shotFile, type HistoryShot, type ShotMedia } from "@/lib/storyboard-history-export";
import { ARCHIVE_BYTES_HEADER, downloadIdentity, verifiedTail } from "./storyboard-download-range";

export type HistoryAccess = {
  userId: string;
  token: string;
  inline: (shot: HistoryShot) => Promise<Blob>;
};

export function videoTicket(shot: HistoryShot, access: HistoryAccess, signal: AbortSignal, filename?: string) {
  const path = "/api/video/storage/" + encodeURIComponent(shot.videoTaskId || "") + "?surface=storyboard-workbench";
  return requestMediaHistoryVideoUrl(path, access.token, {
    userId: access.userId, signal, download: Boolean(filename), filename,
  });
}

export async function historyImage(shot: HistoryShot, access: HistoryAccess, signal: AbortSignal) {
  const url = shot.imageUrl || "";
  if (url.startsWith("blob:")) {
    return readImageDownloadBlob({ kind: "inline_ephemeral", blob: await access.inline(shot) }, access.token, signal);
  }
  const recordId = /^\/api\/media-history\/content\?recordId=([a-f0-9]{64})$/u.exec(url)?.[1];
  if (recordId) return readImageDownloadBlob({ kind: "provider_url", recordId }, access.token, signal);
  const asset = shot.imageAssetId;
  const owned = asset && /^[a-f0-9-]{36}$/iu.test(asset);
  if (!owned && !/^https:\/\//iu.test(url) && !/^\/(?!\/)/u.test(url)) throw new Error("图片地址无效");
  return readImageDownloadBlob({ kind: "legacy_owned", read: async () => {
    const response = await fetch(owned ? "/api/media-history/content?assetId=" + asset : url, {
      headers: owned ? { Authorization: "Bearer " + access.token } : undefined,
      signal, redirect: "error", cache: "no-store",
    });
    if (response.status !== 200) throw new Error(owned && await storageReadNotice(response) || "原图暂不可用");
    return response.blob();
  } }, access.token, signal);
}

export async function checkFailedArchive(taskId: string, access: HistoryAccess, signal: AbortSignal) {
  const params = new URLSearchParams({ taskId, scope: "playback", surface: "storyboard-workbench", checkArchive: "1" });
  const response = await fetch("/api/video/access-ticket?" + params.toString(), {
    headers: { Authorization: "Bearer " + access.token }, cache: "no-store", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  return storageReadNotice(response);
}

// Keep partial bytes only for the current read. A retry always obtains a fresh
// access ticket. Never append a full response or bytes from a different object.
async function readVideo(ticket: () => Promise<string>, signal: AbortSignal) {
  const chunks: Blob[] = [];
  let received = 0, type = "";
  let original: ReturnType<typeof downloadIdentity> = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    const url = await ticket();
    signal.throwIfAborted();
    const response = await fetch(url, {
      signal, cache: "no-store", redirect: "error",
      headers: original ? { Range: `bytes=${received}-`, "If-Range": original.tag } : undefined,
    });
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() || "";
    const matching = original
      ? type === mime && verifiedTail(response, received, original.tag, true)?.total === original.length
      : response.status === 200 && !response.headers.has("content-range");
    if (!matching || !response.body || !["video/mp4", "video/webm", "video/quicktime"].includes(mime)) {
      await response.body?.cancel().catch(() => {});
      throw new Error("视频暂不可下载");
    }
    type = mime;
    if (!original) {
      original = downloadIdentity(response.headers, true);
      if (!original && response.headers.has(ARCHIVE_BYTES_HEADER)) {
        await response.body.cancel().catch(() => {});
        throw new Error("视频文件信息不一致，请重新下载");
      }
      if (!original || response.headers.get("accept-ranges") !== "bytes") {
        const blob = await response.blob();
        const length = Number(response.headers.get("content-length"));
        if (length > 0 && !response.headers.has("content-encoding") && blob.size !== length) throw new Error("视频读取不完整");
        return { blob, type };
      }
    }
    const reader = response.body.getReader();
    const previous = received;
    try {
      for (;;) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > original.length) throw new Error("视频长度不符");
        if (value.byteLength) chunks.push(new Blob([value as Uint8Array<ArrayBuffer>]));
      }
      if (received === original.length) return { blob: new Blob(chunks, { type }), type };
    } catch (error) {
      await reader.cancel().catch(() => {});
      signal.throwIfAborted();
      if (received >= original.length || received === previous) throw error;
    } finally {
      reader.releaseLock();
    }
    if (received === previous) break;
  }
  throw new Error("视频读取不完整");
}

export async function readShotFile(shot: HistoryShot, title: string, kind: ShotMedia, access: HistoryAccess, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(180_000)]);
  if (kind === "image") {
    const blob = await historyImage(shot, access, signal);
    return { blob, extension: blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png" };
  }
  return readVerifiedVideo(() => videoTicket(shot, access, signal, shotFile(shot.order, title, kind)), signal);
}

export async function readVerifiedVideo(ticket: () => Promise<string>, signal: AbortSignal) {
  const { blob, type } = await readVideo(ticket, signal);
  signal.throwIfAborted();
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const signature = String.fromCharCode(...bytes.slice(4, 8));
  const valid = type === "video/webm"
    ? [26, 69, 223, 163].every((b, i) => b === bytes[i])
    : ["ftyp", "moov", "mdat", "wide", "free"].includes(signature);
  if (!valid || blob.size < 16) throw new Error("视频格式无效");
  return { blob, extension: type === "video/webm" ? "webm" : type === "video/quicktime" ? "mov" : "mp4" };
}

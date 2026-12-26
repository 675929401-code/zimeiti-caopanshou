import { readImageDownloadBlob } from "@/lib/generated-image-download";
import { requestMediaHistoryVideoUrl } from "@/lib/media-history-video-preview";
import { shotFile, type HistoryShot, type ShotMedia } from "@/lib/storyboard-history-export";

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
    if (response.status !== 200) throw new Error("原图暂不可用");
    return response.blob();
  } }, access.token, signal);
}

export async function readShotFile(shot: HistoryShot, title: string, kind: ShotMedia, access: HistoryAccess, cancel: AbortSignal) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(180_000)]);
  if (kind === "image") {
    const blob = await historyImage(shot, access, signal);
    return { blob, extension: blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png" };
  }
  const url = await videoTicket(shot, access, signal, shotFile(shot.order, title, kind));
  const response = await fetch(url, { signal, cache: "no-store", redirect: "error" });
  const type = response.headers.get("content-type")?.split(";")[0].toLowerCase();
  if (response.status !== 200 || !type || !["video/mp4", "video/webm", "video/quicktime"].includes(type)) {
    throw new Error("视频暂不可下载");
  }
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const signature = String.fromCharCode(...bytes.slice(4, 8));
  const valid = type === "video/webm"
    ? [26, 69, 223, 163].every((b, i) => b === bytes[i])
    : ["ftyp", "moov", "mdat", "wide", "free"].includes(signature);
  if (!valid || blob.size < 16) throw new Error("视频格式无效");
  return { blob, extension: type === "video/webm" ? "webm" : type === "video/quicktime" ? "mov" : "mp4" };
}

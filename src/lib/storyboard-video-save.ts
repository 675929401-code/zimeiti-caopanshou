import { videoDownloadFile } from "./video-download-file";

type PickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
};

const blocked = (reason: unknown) =>
  reason instanceof DOMException && ["NotSupportedError", "SecurityError"].includes(reason.name);

export function saveFailure(reason: unknown) {
  if (reason instanceof Error && reason.name === "AbortError") return "已取消保存";
  if (reason instanceof Error && ["NotAllowedError", "NoModificationAllowedError", "QuotaExceededError"].includes(reason.name))
    return "写入失败，请检查保存位置的权限和可用空间。";
  if (reason instanceof Error && reason.name === "TimeoutError") return "读取视频超时，请稍后重试。";
  return reason instanceof Error ? reason.message : "视频保存失败，请稍后重试。";
}

// Call from the click handler, before obtaining a short-lived media ticket.
export async function chooseStoryboardFile(name: string, zip = false) {
  const host = window as PickerWindow;
  if (!host.showSaveFilePicker) return null;
  try {
    const accept: Record<string, string[]> = zip ? { "application/zip": [".zip"] } : {
      "video/mp4": [".mp4"], "video/webm": [".webm"], "video/quicktime": [".mov"],
    };
    return await host.showSaveFilePicker({
      suggestedName: name, types: [{ description: zip ? "分镜视频压缩包" : "分镜视频", accept }],
    });
  } catch (error) {
    if (blocked(error)) return null;
    throw error;
  }
}

// Embedded browsers may not provide a native picker. Only the user's explicit
// “Save link as…” may start a download. A normal click must never auto-save.
export async function manualStoryboardSave(blob: Blob, name: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "另存为");
  dialog.style.cssText = "margin:auto;padding:22px;max-width:min(380px,90vw);border:1px solid var(--border);border-radius:16px;color:var(--foreground);background:var(--card);box-shadow:0 16px 70px #0003;pointer-events:auto";
  const title = document.createElement("strong");
  title.textContent = "另存为";
  const info = document.createElement("p");
  info.style.cssText = "margin:12px 0;font-size:14px;line-height:1.65";
  info.textContent = "当前窗口无法直接打开系统对话框。请右键点击下面的文件，选择「链接另存为」并指定保存位置。";
  const link = document.createElement("a");
  link.textContent = name;
  link.download = name;
  link.style.cssText = "display:block;overflow-wrap:anywhere;color:var(--primary);text-decoration:underline";
  link.onclick = link.onauxclick = event => event.preventDefault();
  const close = document.createElement("button");
  close.type = "button";
  close.style.cssText = "display:block;margin:16px 0 0 auto;border-radius:8px;padding:6px 15px;background:var(--muted);cursor:pointer";
  close.textContent = "关闭";
  close.onclick = () => dialog.close();
  dialog.append(title, info, link, close);
  const modal = document.querySelectorAll('[role="dialog"]:not([aria-hidden="true"])');
  (modal[modal.length - 1] || document.body).appendChild(dialog);
  const url = URL.createObjectURL(blob);
  link.href = url;
  let finish!: () => void;
  const closed = new Promise<void>(resolve => {
    finish = resolve;
    dialog.addEventListener("close", finish, { once: true });
    signal.addEventListener("abort", finish, { once: true });
  });
  try { dialog.showModal(); await closed; signal.throwIfAborted(); }
  finally {
    signal.removeEventListener("abort", finish);
    dialog.remove();
    URL.revokeObjectURL(url);
  }
}

export async function writeStoryboardFile(handle: FileSystemFileHandle, blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!blob.size) throw new Error("文件为空，请重新读取。");
  const writer = await handle.createWritable();
  try {
    signal.throwIfAborted();
    await writer.write(blob);
    signal.throwIfAborted();
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

export async function saveStoryboardVideoAs(
  name: string, signal: AbortSignal, read: () => Promise<Blob>, onRead?: () => void,
) {
  signal.throwIfAborted();
  const handle = await chooseStoryboardFile(name);
  signal.throwIfAborted();
  onRead?.();
  const blob = await read();
  signal.throwIfAborted();
  if (!blob.size) throw new Error("视频为空，请重新读取。");
  const file = videoDownloadFile(name, blob.type);
  if (!handle || !handle.name.toLowerCase().endsWith(file.extension)) {
    // Never write e.g. WebM bytes into a file called .mp4.
    await manualStoryboardSave(blob, file.name, signal);
    return "另存为窗口已关闭";
  }
  await writeStoryboardFile(handle, blob, signal);
  return "已保存 · " + handle.name;
}

// The legacy list can contain shots from different projects. Ask once, and
// avoid replacing a file when two projects use the same shot number and name.
export async function chooseStoryboardFolder() {
  const host = window as PickerWindow;
  if (host.showDirectoryPicker) {
    try { return await host.showDirectoryPicker({ mode: "readwrite" }); }
    catch (error) { if (!blocked(error)) throw error; }
  }
  throw new Error("当前窗口无法选择文件夹，请逐个视频使用「另存为」。");
}

export async function saveInStoryboardFolder(dir: FileSystemDirectoryHandle, filename: string, blob: Blob, signal: AbortSignal) {
  const ext = filename.lastIndexOf(".");
  for (let index = 0; index < 1000; index++) {
    signal.throwIfAborted();
    const name = index ? filename.slice(0, ext) + " (" + index + ")" + filename.slice(ext) : filename;
    try { await dir.getFileHandle(name); }
    catch (error) {
      if (error instanceof DOMException && error.name === "TypeMismatchError") continue;
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
      signal.throwIfAborted();
      const handle = await dir.getFileHandle(name, { create: true });
      await writeStoryboardFile(handle, blob, signal);
      return;
    }
  }
  throw new Error("同名文件过多，请另选文件夹。");
}

const extensions = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;
type ImageType = keyof typeof extensions;
type CoverPickerWindow = Window & {
  showSaveFilePicker?: (options: { startIn: "desktop"; suggestedName: string; excludeAcceptAllOption: boolean;
    types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
};

export function coverExportName(ratio: string, mime = "image/png") {
  return `封面-${ratio.replace(":", "x")}.${extensions[mime as ImageType] || "png"}`;
}

type SaveTarget = { handle: FileSystemFileHandle; mime: ImageType | "application/zip" };

export async function chooseCoverFile(ratio: string, previewType?: string, name?: string, zip = false, zipDescription = "封面原图压缩包"): Promise<SaveTarget | null> {
  const host = window as CoverPickerWindow;
  if (!host.showSaveFilePicker) return null;
  const mime = zip ? "application/zip" : previewType && Object.hasOwn(extensions, previewType) ? previewType as ImageType : "image/png";
  const extension = mime === "application/zip" ? "zip" : extensions[mime];
  try {
    const handle = await host.showSaveFilePicker({
      startIn: "desktop", suggestedName: name || coverExportName(ratio, mime), excludeAcceptAllOption: true,
      types: [{ description: zip ? zipDescription : "封面图片", accept: { [mime]: ["." + extension] } }],
    });
    return { handle, mime };
  } catch (error) {
    // A sandboxed browser may expose a picker but refuse to show it.
    if (error instanceof DOMException && ["SecurityError", "NotSupportedError"].includes(error.name)) return null;
    throw error;
  }
}

export async function writeCoverFile(file: SaveTarget, blob: Blob) {
  if ((file.mime === "application/zip") !== (blob.type === "application/zip")) throw new Error("保存格式与文件内容不一致。");
  let content = blob;
  if (blob.type.split(";")[0] !== file.mime) {
    // A legacy image can finish loading after the user picked the suggested PNG.
    const image = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("无法转换封面格式。");
      ctx.drawImage(image, 0, 0);
      content = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        result => result?.type === file.mime ? resolve(result) : reject(new Error("无法生成所选格式的封面。")), file.mime));
    } finally { image.close(); }
  }
  const writer = await file.handle.createWritable();
  try { await writer.write(content); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
}

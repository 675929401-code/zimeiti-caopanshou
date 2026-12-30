import { coverExportName } from "./cover-file-export";
import type { CoverGenerationTask } from "./cover-generation-attempt";

export function albumFileName(task: CoverGenerationTask, mime: string) {
  const title = task.title.replace(/[\\/:*?"<>|\p{Cc}]/gu, " ").replace(/\s+/gu, " ").trim();
  return `${Array.from(title).slice(0, 42).join("") || "作品"}-${coverExportName(task.ratio, mime)}`;
}

// Store originals sequentially, with no image conversion or second compression pass.
export async function coverAlbumArchive(tasks: CoverGenerationTask[], read: (task: CoverGenerationTask) => Promise<Blob>, signal: AbortSignal) {
  if (!tasks.length) throw new Error("请先选择封面");
  const { Zip, ZipPassThrough } = await import("fflate");
  const parts: Blob[] = [];
  const archive = new Zip((error, data) => {
    if (error) throw error;
    parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  for (const [index, task] of tasks.entries()) {
    signal.throwIfAborted();
    const image = await read(task);
    if (!image.size || !/^image\/(png|jpeg|webp)$/iu.test(image.type.split(";")[0])) throw new Error("无法读取封面原图");
    const entry = new ZipPassThrough(`${String(index + 1).padStart(2, "0")}-${albumFileName(task, image.type.split(";")[0])}`);
    archive.add(entry);
    const chunkSize = 1024 * 1024;
    for (let start = 0; start < image.size; start += chunkSize) {
      signal.throwIfAborted();
      const end = start + chunkSize;
      entry.push(new Uint8Array(await image.slice(start, end).arrayBuffer()), end >= image.size);
    }
  }
  signal.throwIfAborted();
  archive.end();
  return new Blob(parts, { type: "application/zip" });
}

import { createHash } from "node:crypto";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

const types: Record<string, string> = {
  js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  woff: "font/woff", woff2: "font/woff2",
};
const candidate = /^candidate-[0-9a-f]{12}-r([0-9]+)$/;
const maxSize = 12 * 1024 * 1024;

function publicType(parts: string[]) {
  if (parts.length < 2 || parts.length > 14 ||
      parts.some(p => !/^[a-zA-Z0-9_@()[\].-]{1,160}$/.test(p) || p.startsWith("."))) return;
  const file = parts[parts.length - 1];
  const ext = file.split(".").at(-1) || "";
  if (!/(?:^|[.-])[a-f0-9]{12,64}(?:-[a-z]+)?\.(js|css|woff2?)$/.test(file)) return;
  if (parts[0] === "chunks" && ext === "js") return types.js;
  if (parts.length !== 2) return;
  if (parts[0] === "css" && ext === "css") return types.css;
  if (parts[0] === "media" && (ext === "woff" || ext === "woff2")) return types[ext];
}

type Index = Map<string, string>;
async function loadIndex(root: string, id: string): Promise<Index> {
  const manifest = join(root, "release-manifest.json");
  if (await realpath(manifest) !== manifest || (await stat(manifest)).size > 32 * 1024 * 1024) return new Map();
  const data = JSON.parse(await readFile(manifest, "utf8"));
  const hashes: Index = new Map();
  if (data.projectId !== "zimeiti-caopanshou" || data.kind !== "immutable-standalone-service-artifact" ||
      data.service !== "web" || data.releaseId !== id || data.deployable !== true || data.rehearsal !== false) return hashes;
  for (const entry of data.files) {
    if (entry.kind === "file" && entry.path.startsWith(".next/static/") && entry.bytes <= maxSize) {
      hashes.set(entry.path, entry.sha256);
    }
  }
  return hashes;
}

// The current Next filesystem has first refusal. Only previous immutable, publicly
// hashed code and fonts may be read here, never archives, maps, uploads or APIs.
export function previousWebAssets(releases: string, current: string) {
  const active = candidate.exec(current);
  const indexes = new Map<string, Promise<Index>>();
  let previous: Promise<string[]> | undefined;
  return async (parts: string[]) => {
    const type = publicType(parts);
    if (!active || !type) return;
    previous ??= readdir(releases).then(names => names
      .filter(name => Number(candidate.exec(name)?.[1]) < Number(active[1]))
      .sort((a, b) => Number(b.split("-r")[1]) - Number(a.split("-r")[1]))
      .slice(0, 8)).catch(() => []);
    const relative = [".next", "static", ...parts].join("/");
    for (const id of await previous) {
      const root = join(releases, id, "web");
      const file = join(root, relative);
      try {
        if (await realpath(file) !== file) continue;
        const info = await stat(file);
        if (!info.isFile() || info.size > maxSize) continue;
        const index = indexes.get(id) ?? loadIndex(root, id);
        indexes.set(id, index);
        const hash = (await index).get(relative);
        if (!hash) continue;
        const content = await readFile(file);
        if (createHash("sha256").update(content).digest("hex") === hash) return { content, type };
      } catch { /* A previous release can be absent or retired during a request. */ }
    }
  };
}

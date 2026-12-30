import { createHash } from "node:crypto";
import type { GeneratedImageReference } from "@/lib/generated-image-reference";
import type { storageManager } from "@/storage/object";

type Region = { left: number; top: number; width: number; height: number };
type Inputs = { userId: string; reference: GeneratedImageReference };
type Sources = {
  read: (input: Inputs) => Promise<{ buffer: Buffer }>;
  storage: Pick<typeof storageManager, "upload" | "getSignedUrl">;
};

// Only an isolated light separator with darker content on BOTH sides is trusted.
// A visual guess about a pair of objects in an ordinary photograph is insufficient.
function separator(values: number[], from: number, to: number) {
  const n = values.length;
  const candidates: {start: number; end: number}[] = [];
  for (let i = Math.floor(n * from); i < Math.ceil(n * to); i++) {
    if (values[i] < 0.93) continue;
    const start = i;
    while (i < n && values[i] >= 0.93) i++;
    const margin = Math.max(4, Math.ceil(n * 0.012));
    if (i - start <= Math.ceil(n * 0.013) && values[start - margin] < 0.72 && values[i + margin] < 0.72) {
      candidates.push({start, end:i});
    }
  }
  return candidates;
}

function isCaption(strip: number[]) {
  return strip.filter(n => n > 0.78).length >= strip.length * 0.65
    && strip.filter(n => n < 0.96).length >= 3
    && strip.reduce((sum,n) => sum+n,0) >= strip.length * 0.8;
}

// Some generators repeat the caption band below EACH pair of images. Find
// both outer edges, never split on a margin or a gap between lines of text.
function rowCaptions(rows: number[], footer: number) {
  const h = rows.length;
  const padding = Math.max(3, Math.ceil(h * 0.006));
  const bands: {start: number; end: number}[] = [];
  for (let start = Math.floor(h * 0.38); start < h * 0.52; start++) {
    if (rows[start - 1] >= 0.78 || rows[start] < 0.93) continue;
    if (rows.slice(start, start + padding).some(n => n < 0.93)) continue;
    for (let end = start + Math.ceil(h * 0.025); end <= start + h * 0.11; end++) {
      if (rows[end] >= 0.78 || rows[end - 1] < 0.93) continue;
      if (Math.abs(start - (footer - end)) > h * 0.045) continue;
      if (rows.slice(end - padding, end).some(n => n < 0.93)) continue;
      if (isCaption(rows.slice(start, end))) bands.push({ start, end });
    }
  }
  return bands;
}

// Validate the two rows independently. A six-cell board, footer, or an
// unrelated photo must never become the starting image of a five-shot clip.
function fiveRegions(data: Buffer, width: number, rows: number[], footer: number): Region[] | null {
  const height = rows.length;
  const lines = separator(rows, 0.1, (footer - 2) / height);
  if (lines.length !== 2) return null;
  const [first, second] = lines;
  const gap = Math.max(3, Math.ceil(Math.min(width, height) * 0.005));
  const bands = [[0, first.start], [first.end, second.start], [second.end, footer]];
  if (bands.some(([a, b]) => b - a < 0.17 * height || b - a > 0.4 * height)
    || Math.abs(first.start - (second.start - first.end)) > 0.075 * height) return null;
  const seams = bands.map(([a, b]) => {
    const light = Array<number>(width).fill(0);
    for (let y = a; y < b; y++) {
      for (let x = 0; x < width; x++) if (data[y * width + x] >= 222) light[x]++;
    }
    return separator(light.map(n => n / (b - a)), 0.1, 0.9);
  });
  if (seams[0].length !== 1 || seams[1].length !== 1 || seams[2].length) return null;
  const upper = seams[0][0], middle = seams[1][0];
  if (Math.abs(upper.start - middle.start) > width * 0.018
    || [upper, middle].some(s => s.start < width * 0.43 || s.end > width * 0.57)) return null;
  return bands.flatMap(([a, b], i) => {
    const top = a === 0 ? 0 : a + gap;
    const region = { top, height: b - top - gap, left: 0, width };
    if (i === 2) return [region];
    const { start, end } = seams[i][0];
    return [{ ...region, width: start - gap }, { ...region, left: end + gap, width: width - end - gap }];
  });
}

export async function splitStoryboardPanels(bytes: Buffer, panelCount: 4 | 5 = 4): Promise<Region[] | null> {
  const { default: sharp } = await import("sharp");
  const decoder = sharp(bytes, { limitInputPixels: 32_000_000, failOn: "error" });
  const meta = await decoder.metadata();
  if ((meta.orientation && meta.orientation !== 1) || (meta.pages ?? 1) !== 1
    || typeof meta.width !== "number" || typeof meta.height !== "number"
    || Math.min(meta.width, meta.height) < 320) return null;
  const { data, info: { width, height } } = await decoder.removeAlpha().greyscale().raw().toBuffer({resolveWithObject:true});
  const rows = new Array<number>(height).fill(0);
  const cols = new Array<number>(width).fill(0);
  const sample = Math.floor(height * 0.82);
  for (let y=0;y<height;y++) {
    for (let x=0;x<width;x++) {
      if (data[y*width+x] >= 222) {
        rows[y]++;
        if (y < sample) cols[x]++;
      }
    }
    rows[y] /= width;
  }
  // Do not infer a fixed 10% footer. Verify a light strip with text and a
  // distinct transition from actual picture content, otherwise leave it alone.
  const end = rows.findIndex((r,i) => i >= sample && r > 0.93 && rows[i-4] < 0.78);
  if (end < 0 || end > height*0.97 || !isCaption(rows.slice(end))) return null;
  if (panelCount === 5) return fiveRegions(data, width, rows, end);
  const verticals = separator(cols.map(n => n / sample), 0.43, 0.57);
  if (verticals.length !== 1) return null;
  const [vertical] = verticals;
  const bands = rowCaptions(rows, end);
  const lines = separator(rows, 0.38, 0.54)
    .filter(line => !bands.some(b => b.start <= line.start && line.end <= b.end));
  if (bands.length + lines.length !== 1) return null;
  const horizontal = bands[0] ?? lines[0];
  if (Math.abs(horizontal.start - (end - horizontal.end)) > height*0.11) return null;
  const gap = Math.max(3,Math.ceil(Math.min(width,height)*0.005));
  const xs = [[0,vertical.start-gap],[vertical.end+gap,width]];
  const ys = [[0,horizontal.start-gap],[horizontal.end+gap,end-gap]];
  return ys.flatMap(([top,bottom])=>xs.map(([left,right])=>({left,top,width:right-left,height:bottom-top})));
}

// The single-image endpoint follows the first image aspect even when size is set.
// Keep the same scale on both axes. In a wide panel find a quiet crop boundary
// near the centre so a face or a moving object is less likely to be sliced.
export function fitStoryboardStart(region: Region, pixels: Buffer, aspect: string): Region | null {
  if (!/^(?:16:9|9:16|1:1|4:3|3:4)$/.test(aspect)) return null;
  const [x, y] = aspect.split(":").map(Number);
  const scale = Math.floor(Math.min(region.width / x, region.height / y));
  const width = x * scale, height = y * scale;
  if (!scale || width * height < region.width * region.height * 0.35) return null;
  const spare = region.width - width;
  let offset = Math.round(spare / 2);
  if (spare > region.width * 0.12) {
    const step = Math.max(1, Math.floor(region.width / 320));
    const energy = (column: number) => {
      let score = 0;
      for (let r = 2; r < region.height - 2; r += 2) {
        const index = r * region.width + column;
        score += Math.abs(pixels[index - 2] - pixels[index + 2])
          + Math.abs(pixels[index - region.width * 2] - pixels[index + region.width * 2]);
      }
      return score / region.height;
    };
    let best = Infinity;
    for (let at = Math.ceil(spare * 0.26); at <= spare * 0.74; at += step) {
      const cost = energy(at) + energy(at + width - 1) + Math.abs(at / spare - 0.5) * 24;
      if (cost < best) { best = cost; offset = at; }
    }
  }
  return { width, height, left: region.left + offset, top: region.top + Math.floor((region.height - height) / 2) };
}

// verifiedBuffer is supplied only from the server's authenticated COS bridge
// after ownership, size, and content type checks. Never take bytes from a form.
export async function prepareStoryboardPanels(input: (Inputs | {userId:string; verifiedBuffer:Buffer}) & { firstOnly?: boolean; panelCount?: 4 | 5; aspectRatio?: string }, deps?: Sources): Promise<string[] | null> {
  if (!input.userId.trim() || ("reference" in input && input.reference.transform)) return null;
  try {
    const buffer = "verifiedBuffer" in input
      ? input.verifiedBuffer
      : (await (deps?.read ?? (await import("./generated-image-reference")).readGeneratedImageMaterial)({
        userId: input.userId, reference: input.reference,
      })).buffer;
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.byteLength > 25 * 1024 * 1024) {
      throw Error("PANEL_SIZE");
    }
    if (input.panelCount === 5 && !input.firstOnly) return null;
    const regions = await splitStoryboardPanels(buffer, input.panelCount);
    if (!regions) return null;
    const { default: sharp } = await import("sharp");
    if (input.panelCount === 5) {
      const pixels = await sharp(buffer, { limitInputPixels: 32_000_000, failOn: "error" })
        .extract(regions[0]).removeAlpha().greyscale().raw().toBuffer();
      const first = fitStoryboardStart(regions[0], pixels, input.aspectRatio || "16:9");
      if (!first) return null;
      regions[0] = first;
    }
    const storage = deps?.storage ?? (await import("@/storage/object")).storageManager;
    const owner = createHash("sha256").update(input.userId).digest("hex").slice(0,16);
    const prefix = "video-inputs/generated-provider-bridge/" + owner + "/panels/";
    const urls: string[] = [];
    // Single-frame routes must not upload or expose any other panels.
    for (const region of input.firstOnly ? regions.slice(0, 1) : regions) {
      const panel = await sharp(buffer, { limitInputPixels: 32_000_000, failOn: "error" })
        .extract(region).flatten({background:"#fff"}).jpeg({quality:95,chromaSubsampling:"4:4:4"}).toBuffer();
      const fileName = createHash("sha256").update(panel).digest("hex") + ".jpg";
      // Same private, owner-scoped object for identical content on the same day.
      // No image generation, public-read grant, or new entry in the user's gallery.
      const result = await storage.upload(panel,fileName,"image/jpeg",{
        providerType:"tencent_cos", strictProvider:true, publicRead:false, category:"image",
        prefix, fileName, source:"storyboard-video-panels",
      });
      const middle = result.key.slice(prefix.length,-fileName.length);
      if(result.provider!=="tencent_cos" || result.isPublic || result.size!==panel.length || result.contentType!=="image/jpeg"
        || !result.key.startsWith(prefix) || !result.key.endsWith(fileName) || !/^\d{4}\/\d\d\/\d\d\/$/u.test(middle)) throw Error("PANEL_STORAGE");
      const link = await storage.getSignedUrl(result.key,{expireTime:3600},"tencent_cos");
      const url = new URL(link);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || !url.search
        || !/^[a-z0-9][a-z0-9-]{0,62}\.cos\.[a-z0-9-]+\.myqcloud\.com$/iu.test(url.hostname)
        || decodeURIComponent(url.pathname.slice(1)) !== result.key) throw Error("PANEL_URL");
      urls.push(link);
    }
    return urls;
  } catch {
    // Never show provider URLs or signing parameters in task errors.
    throw new Error("分镜图分格准备失败，视频尚未发送。请检查原图和存储后重试。");
  }
}

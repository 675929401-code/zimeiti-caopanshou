import { previousWebAssets } from "@/lib/server/previous-web-assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const active = /^\/data\/web\/releases\/(candidate-[0-9a-f]{12}-r[0-9]+)\/web$/.exec(process.cwd());
const lookup = active ? previousWebAssets("/data/web/releases", active[1]) : undefined;

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string[] }> }) {
  const asset = await lookup?.((await params).asset);
  if (!asset) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(asset.content), { headers: {
    "Content-Type": asset.type,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  } });
}

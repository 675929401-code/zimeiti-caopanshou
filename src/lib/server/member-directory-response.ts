import { createHash } from "node:crypto";

// Call only AFTER applying workspace, visibility and member pricing rules.
// No cross-request cache. A changed permission or price invalidates the old response.
export function memberDirectoryResponse(request: Request, projection: object) {
  const body = JSON.stringify(projection);
  const tag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
  const headers = {
    ETag: "W/" + tag,
    "Cache-Control": "private, no-store, max-age=0",
    Vary: "Authorization, Cookie, X-Storyboard-Directory",
  };
  const known = request?.headers.get("if-none-match")?.split(",").some(value => value.trim().replace(/^W\//, "") === tag);
  if (known) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

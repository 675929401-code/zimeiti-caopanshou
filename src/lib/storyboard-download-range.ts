// Only immutable, owned storyboard archives can advertise resumable reads.
// A new media ticket still goes through the entire ownership/expiry check.
function version(value: string | null) {
  return value && /^"[a-zA-Z0-9._-]{1,128}"$/u.test(value) ? value : null;
}

function byteCount(value: string | null) {
  const n = value && /^[1-9]\d*$/u.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(n) ? n : 0;
}

export function resumeRequest(headers: Headers) {
  const start = byteCount(/^bytes=([1-9]\d*)-$/u.exec(headers.get("range") || "")?.[1] || null);
  const tag = version(headers.get("if-range"));
  return start && tag ? { start, tag } : null;
}

// Next may stream a Route Handler with chunked transfer and strip Content-Length.
// Only the same-origin proxy can supply this fallback. Require the CDN's real
// Content-Length when validating its response on the server.
export const ARCHIVE_BYTES_HEADER = "X-Storyboard-Body-Bytes";
export function downloadIdentity(headers: Headers, fromProxy = false) {
  const reported = headers.get("content-length");
  const proxyLength = fromProxy ? headers.get(ARCHIVE_BYTES_HEADER) : null;
  if (reported !== null && proxyLength !== null && reported !== proxyLength) return null;
  const length = byteCount(reported ?? proxyLength);
  const tag = version(headers.get("etag"));
  if (!tag || !length || !/^(?:identity)?$/iu.test(headers.get("content-encoding") || "")) return null;
  return { length, tag };
}

export function verifiedTail(response: Response, start: number, tag: string, fromProxy = false) {
  const identity = downloadIdentity(response.headers, fromProxy);
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/iu.exec(response.headers.get("content-range") || "");
  if (response.status !== 206 || !range || !identity || identity.tag !== tag) return null;
  const total = byteCount(range[3]);
  if (!total || Number(range[1]) !== start || Number(range[2]) !== total - 1 || identity.length !== total - start) return null;
  return { ...identity, total };
}

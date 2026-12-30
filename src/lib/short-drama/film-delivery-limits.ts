// A completed export must be readable through the owner-scoped download endpoint.
export const MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024;
export const MAX_SUBTITLE_BYTES = 1024 * 1024;
export const FINAL_ASSEMBLY_MAX_SHOTS = 120;
export const FINAL_ASSEMBLY_MAX_SOURCE_BYTES = 512 * 1024 * 1024;

// Only the dated MP4 keys written by managedVideoPrefix("short-drama")
// qualify for the larger single-object budget. Legacy keys stay at 25 MiB.
export function filmSourceReadLimit(key: string) {
  return /^videos\/scoped\/short-drama\/\d{4}\/\d{2}\/\d{2}\/[A-Za-z0-9_-]{1,180}\.[mM][pP]4$/u.test(key)
    ? MAX_DOWNLOAD_BYTES : 25 * 1024 * 1024;
}

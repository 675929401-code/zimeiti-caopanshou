/** Keep the two creation studios and their subroutes on their own palettes. */
export const INDEPENDENT_STUDIO_PATH = /^\/(?:youcai|commerce|commerce-agent)(?:\/|$)/u;
// Neutral host for studio CSS. Each studio still owns its own day/night controls.
export const STUDIO_HOST_THEME = "soft-white";

export function usesWorkspacePalette(pathname: string | null | undefined): boolean {
  return Boolean(pathname && !INDEPENDENT_STUDIO_PATH.test(pathname)
    && !/^\/(?:short-drama|tools\/film-studio)(?:\/|$)/u.test(pathname));
}

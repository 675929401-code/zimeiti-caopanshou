export const MAIN_SITE_LOGIN = "/?login=1";

const PUBLIC_UNAUTHENTICATED_PATHS = new Set([
  "/",
  "/about",
  "/announcements",
  "/articles",
  "/demo/experience",
  "/demo/popup-styles",
  "/forgot-password",
  "/help",
  "/login",
  "/payment/result",
  "/plugin-guide",
  "/register",
  "/youcai/about",
  "/youcai/articles",
]);

const PUBLIC_UNAUTHENTICATED_PREFIXES = [
  "/articles/",
  "/commerce/canvas-share/",
  "/help/",
  "/share/canvas/",
  "/youcai/articles/",
  "/youcai/share/",
];

function normalizePathname(pathname: string): string {
  const clean = pathname.trim().split(/[?#]/u, 1)[0] || "/";
  if (clean === "/") return clean;
  return clean.replace(/\/+$/u, "") || "/";
}

function isAdminPage(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/** The page login boundary owns product entrances; public and shared pages stay open. */
export function requiresMainSiteSignIn(pathname: string | null): boolean {
  if (!pathname) return false;
  const normalized = normalizePathname(pathname);
  return !isAdminPage(normalized)
    && !PUBLIC_UNAUTHENTICATED_PATHS.has(normalized)
    && !PUBLIC_UNAUTHENTICATED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/** Preserve the legacy safety fallback only for the separately protected admin shell. */
export function shouldReturnUnauthenticatedVisitorHome(pathname: string): boolean {
  return isAdminPage(normalizePathname(pathname));
}

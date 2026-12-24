"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { readStoredToolTab } from "@/app/tools/toolbox-tabs";
import type { AppLink } from "./application-links";

export function workspaceHref(route: string) {
  if (route === "/") return "/?home=library";
  return route === "/tools" ? "/tools?tab=" + readStoredToolTab() : route;
}

// Only warm a single, published, internal workbench on sustained intent.
// Never fetch application data or activate a studio just because it is visible.
export function useWorkspaceIntent() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (item: AppLink) => {
    const warm = () => {
      cancel();
      if (item.external || !/^\/(?:$|(?:storyboard-workbench|video|cover|tools|voice-studio|publish-center|media-history)(?:[/?]|$))/.test(item.route)) return;
      const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
      if (connection?.saveData || connection?.effectiveType?.includes("2g") || !navigator.onLine) return;
      const href = workspaceHref(item.route);
      if (href.split("?")[0] !== location.pathname) router.prefetch(href);
    };
    return {
      onPointerEnter: (e: React.PointerEvent) => {
        cancel();
        if (e.pointerType === "mouse") timer.current = setTimeout(warm, 80);
      },
      onPointerLeave: cancel,
      onPointerDown: cancel,
      onFocus: (e: React.FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) warm(); },
    };
  };
}

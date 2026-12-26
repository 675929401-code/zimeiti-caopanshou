"use client";

import { useApp } from "@/contexts/app-context";
import { usePhoneViewport } from "@/hooks/use-phone-viewport";

// Defer corner previews only. The inbox, unread count and delivery remain active.
export function useDeferToolNotifications(pathname: string | null) {
  const phone = usePhoneViewport();
  const { state } = useApp();
  // On desktop the corner card covers Send and Stop. Queue it until the
  // reader leaves chat. Phone chat already places reminders at the top.
  if (!phone && pathname === "/" && state.view === "chat") return true;
  return phone && (pathname === "/tools" || pathname === "/formatter" || pathname === "/segmenter" || pathname === "/extract");
}

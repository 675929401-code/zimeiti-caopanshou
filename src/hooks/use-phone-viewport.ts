"use client";

import { useSyncExternalStore } from "react";
import { PHONE_VIEWPORT } from "@/lib/themes";

const isPhone = () => window.matchMedia(PHONE_VIEWPORT).matches;
const serverSnapshot = () => false;
function subscribe(callback: () => void) {
  const media = window.matchMedia(PHONE_VIEWPORT);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

export function usePhoneViewport() {
  return useSyncExternalStore(subscribe, isPhone, serverSnapshot);
}

"use client";

import { createContext, useContext } from "react";

const COOKIE_NAME = "entered_app";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

const EnteredAppContext = createContext(false);

export function EnteredAppCookieProvider({ initialEntered, children }: { initialEntered: boolean; children: React.ReactNode }) {
  return <EnteredAppContext.Provider value={initialEntered}>{children}</EnteredAppContext.Provider>;
}

/** 服务端渲染阶段就能知道“这个浏览器之前进过应用”，用于跳过 landing 输出。 */
export function useInitialEnteredApp(): boolean {
  return useContext(EnteredAppContext);
}

function readCookie(): string {
  try {
    return document.cookie.split("; ").find((part) => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1) || "";
  } catch {
    return "";
  }
}

export function rememberEnteredApp(): void {
  try {
    document.cookie = `${COOKIE_NAME}=1; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  } catch {}
}

export function forgetEnteredApp(): void {
  try {
    document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {}
}

export function hasEnteredAppCookie(): boolean {
  return readCookie() === "1";
}

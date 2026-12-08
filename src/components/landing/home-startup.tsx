"use client";

import { useEffect, useRef } from "react";
import { platformBrandLogoUrl, usePlatformBranding } from "@/hooks/use-platform-branding";
import { useApp } from "@/contexts/app-context";
import { resolveAgentAvatarUrl } from "@/lib/utils";
import styles from "./home-startup.module.css";

const readyEvent = "home-startup-ready";
// 首屏头像数：与广场首屏可见卡片数量相当。
const PRELOAD_AVATARS = 10;
// 水合完成后再给头像解码留一点时间，但绝不把等待拖长。
const AVATAR_WAIT_MS = 2500;

// The contents belong to the document bootstrap so it can update them before hydration.
const splashMarkup = `
  <dialog class="${styles.dialog}" aria-labelledby="home-startup-brand"
    aria-describedby="home-startup-message" data-home-startup>
    <div class="${styles.content}">
      <div class="${styles.mark}" aria-hidden="true">
        <span class="${styles.ring}"></span>
        <span class="${styles.logo}">AI<img alt="" data-startup-logo hidden fetchpriority="low"></span>
      </div>
      <h2 id="home-startup-brand" class="${styles.brand}">自媒体操盘手</h2>
      <p id="home-startup-message" class="${styles.message}" role="status" data-startup-message>正在准备工作台</p>
      <p class="${styles.elapsed}" data-startup-seconds aria-hidden="true"></p>
      <button type="button" class="${styles.retry}" hidden>重新加载</button>
    </div>
  </dialog>
`;

const startupScript = `(() => {
  if (location.pathname !== "/" || document.readyState !== "loading") return;
  const host = document.currentScript?.previousElementSibling;
  const splash = host?.querySelector("[data-home-startup]");
  if (!(splash instanceof HTMLDialogElement) || !splash.showModal) return;
  const title = splash.querySelector("#home-startup-brand");
  const seconds = splash.querySelector("[data-startup-seconds]");
  const message = splash.querySelector("[data-startup-message]");
  const logo = splash.querySelector("[data-startup-logo]");
  const retry = splash.querySelector("button");
  let elapsedTimer = 0;
  let retryTimer = 0;

  function updateElapsed() {
    seconds.textContent = "已等待 " + (performance.now() / 1000).toFixed(1) + " 秒";
  }

  const showTimer = window.setTimeout(() => {
    if (!splash.isConnected) return;
    if (host.dataset.brand) title.textContent = host.dataset.brand;
    if (host.dataset.logo) {
      logo.addEventListener("load", () => { logo.hidden = false; }, { once: true });
      logo.src = host.dataset.logo;
    }
    updateElapsed();
    splash.showModal();
    elapsedTimer = window.setInterval(updateElapsed, 100);
    retryTimer = window.setTimeout(() => {
      message.textContent = "页面加载较慢";
      retry.hidden = false;
      retry.focus();
    }, 11500);
  }, 500);

  function finish() {
    window.clearTimeout(showTimer);
    window.clearInterval(elapsedTimer);
    window.clearTimeout(retryTimer);
    if (splash.open) splash.close();
  }

  host.addEventListener(${JSON.stringify(readyEvent)}, finish, { once: true });
  splash.addEventListener("close", finish, { once: true });
  retry.addEventListener("click", () => location.reload());
})();`;

export function HomeStartup() {
  const host = useRef<HTMLDivElement>(null);
  const branding = usePlatformBranding();
  const { state } = useApp();
  const agents = state.agents;
  const isAuthenticated = state.auth.isAuthenticated;
  const signature = agents.map((agent) => agent.id).join(",");
  const finished = useRef(false);

  useEffect(() => {
    if (finished.current) return;
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      host.current?.dispatchEvent(new Event(readyEvent));
    };

    // 未登录访客看到的是落地页，不需要等广场头像。
    if (!isAuthenticated) {
      finish();
      return;
    }
    // 已登录但目录还没到：等目录到达，最多 2.5 秒。
    if (!Array.isArray(agents) || agents.length === 0) {
      const timer = window.setTimeout(finish, AVATAR_WAIT_MS);
      return () => window.clearTimeout(timer);
    }

    // 目录已到：先解码首屏头像，再关启动层，避免广场头像一张张蹦出来。
    const urls = [...new Set(
      agents
        .slice(0, PRELOAD_AVATARS)
        .map((agent) => resolveAgentAvatarUrl(agent.id, agent.name || "", agent.iconUrl || ""))
        .filter(Boolean),
    )];
    if (urls.length === 0) {
      finish();
      return;
    }

    let remaining = urls.length;
    let settled = false;
    const timer = window.setTimeout(finish, AVATAR_WAIT_MS);
    const doneOne = () => {
      if (settled) return;
      remaining -= 1;
      if (remaining <= 0) {
        settled = true;
        window.clearTimeout(timer);
        finish();
      }
    };
    urls.forEach((url) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = doneOne;
      image.onerror = doneOne;
      image.src = url;
    });
    return () => {
      settled = true;
      window.clearTimeout(timer);
    };
  }, [agents, isAuthenticated, signature]);

  return (
    <>
      <div
        ref={host}
        className={styles.host}
        data-brand={branding.brand.name}
        data-logo={platformBrandLogoUrl(branding)}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: splashMarkup }}
      />
      <script dangerouslySetInnerHTML={{ __html: startupScript }} />
    </>
  );
}

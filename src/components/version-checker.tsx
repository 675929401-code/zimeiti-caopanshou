"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import styles from "./version-checker.module.css";

const SNOOZE_KEY = "site-update:later:v1";
const QUIET_MS = 4 * 60 * 60 * 1000;
type Deferred = { page: string; release: string; until: number };

function readDeferred(): Deferred | null {
  try {
    return JSON.parse(sessionStorage.getItem(SNOOZE_KEY) || "null");
  } catch {
    return null;
  }
}

async function fetchRelease(signal: AbortSignal): Promise<string | null> {
  const res = await fetch("/api/version", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!res.ok) return null;
  const data = await res.json();
  // Production releases may reuse BUILD_ID. The combined hash also includes the commit.
  const id = data?.hash;
  if (typeof id !== "string" || !/^[\w.:-]{1,200}$/.test(id) ||
      /^(unknown|dev|undefined|null|0)$/i.test(id) || data.env === "DEV") return null;
  return id;
}

export function VersionChecker({ workspace = false }: { workspace?: boolean } = {}) {
  const [release, setRelease] = useState("");
  const [compact, setCompact] = useState(false);
  const [status, setStatus] = useState<"idle" | "checking" | "retry">("idle");
  const page = useRef("");
  const deferred = useRef<Deferred | null>(null);
  const check = useRef<((manual: boolean) => void) | null>(null);

  useEffect(() => {
    const original = document.documentElement.dataset.pageRelease || "";
    page.current = original;
    deferred.current = readDeferred();
    let shown = "";
    let request: AbortController | undefined;
    let checkingManually = false;
    let lastCheck = 0;

    const poll = async (manual = false) => {
      if (checkingManually || (!manual && (document.hidden || request))) return;
      // A click takes priority over a background request. Never reload after an old response.
      request?.abort();
      const controller = new AbortController();
      request = controller;
      checkingManually = manual;
      if (manual) setStatus("checking");
      lastCheck = Date.now();
      try {
        const id = await fetchRelease(controller.signal).catch(() => null);
        if (controller.signal.aborted) return;
        if (!id) {
          if (manual) setStatus("retry");
          return;
        }
        if (!page.current) page.current = id;
        if (id === page.current) {
          // The service may have rolled back while the page stayed open.
          shown = "";
          setRelease("");
          setStatus("idle");
          return;
        }
        if (manual) {
          setStatus("idle");
          window.location.reload();
          return;
        }
        if (shown !== id) {
          const later = deferred.current;
          shown = id;
          setRelease(id);
          setStatus("idle");
          setCompact(Boolean(later && later.page === page.current &&
            (later.release === id || later.until > Date.now())));
        }
      } finally {
        if (request === controller) {
          request = undefined;
          checkingManually = false;
        }
      }
    };
    check.current = poll;
    const resume = () => {
      if (!document.hidden && Date.now() - lastCheck > 5000) void poll();
    };
    void poll();
    const initial = window.setTimeout(() => void poll(), 30000);
    const interval = window.setInterval(() => void poll(), 90000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    return () => {
      request?.abort();
      check.current = null;
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
    };
  }, []);

  if (!release) return null;
  const later = () => {
    deferred.current = { page: page.current, release, until: Date.now() + QUIET_MS };
    try { sessionStorage.setItem(SNOOZE_KEY, JSON.stringify(deferred.current)); } catch { /* private mode */ }
    setCompact(true);
    setStatus("idle");
  };
  const busy = status === "checking";
  const here = window.location.pathname + window.location.search + window.location.hash;
  return <div className={styles.anchor} data-workspace={workspace} data-version-notice="">
    {compact ? (
      <button type="button" className={styles.compact} onClick={() => setCompact(false)}
        aria-label="展开版本更新提示">
        <RefreshCw size={14} aria-hidden /> 有新版本
      </button>
    ) : (
      <section className={styles.panel} aria-label="版本更新">
        <div className={styles.title}><RefreshCw size={17} aria-hidden />新版本已就绪</div>
        <p role="status">{status === "retry" ? "暂时无法连接，已保留当前页面，请稍后重试。" :
          "可以继续使用。更新会刷新本页，请先保存内容。"}</p>
        <div className={styles.actions}>
          <a href={here} target="_blank" rel="noopener noreferrer" aria-disabled={busy}
            onClick={event => { if (busy) event.preventDefault(); else later(); }}>
            新窗口打开<ArrowUpRight size={14} aria-hidden />
          </a>
          <button type="button" disabled={busy} onClick={later}>稍后</button>
          <button type="button" className={styles.primary} disabled={busy} onClick={() => check.current?.(true)}>
            {busy ? "正在检查…" : status === "retry" ? "重试更新" : "立即更新"}
          </button>
        </div>
      </section>
    )}
  </div>;
}

"use client";

import Image from "next/image";
import { OpeningComparison } from "./creator-story";
import { CreatorAgents } from "./creator-agents";
import { LandingIndustryScripts, ProjectPreview } from "./landing-industry-scripts";
import { OrbitalStage, useLandingMotion } from "./orbital-stage";
import { useLandingPanelWheel } from "./use-landing-panel-wheel";
import type { LandingStoryId } from "@/lib/landing-example";
import loginArtwork from "@/assets/landing/creator-desk.webp";
import {
  ArrowRight,
  ChevronDown,
  Copy,
  Mail,
  MessageCircle,
  Menu,
  Phone,
  QrCode,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { PHONE_VIEWPORT } from "@/lib/themes";
import { UserThemeSwitcher } from "@/components/user-theme-switcher";
import { BrandContactButton } from "@/components/brand-contact-panel";
import { FeatureErrorBoundary } from "@/components/feature-error-boundary";
import { handlePlatformBrandLogoError, platformBrandAssetUrl, platformBrandLogoUrl, usePlatformBranding } from "@/hooks/use-platform-branding";
import "./soft-white-landing.css";
import "./operating-home-v2.css";
import "./landing-login-themes.css";
import "./landing-spatial.css";
import "./landing-continuity.css";
import "./landing-orbit.css";

function DrawerLogin() {
  const [Form, setForm] = useState<typeof import("@/components/login-form").LoginForm | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    import("@/components/login-form").then(
      module => { if (active) setForm(() => module.LoginForm); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);
  if (Form) return <Form embedded showEmailRecovery />;
  return failed ? (
    <div className="swh-login-loading" role="alert">
      登录面板加载失败，请检查网络。
      <button type="button" className="swh-inline-action" onClick={() => {
        setFailed(false);
        setAttempt(value => value + 1);
      }}>重新加载</button>
    </div>
  ) : <div className="swh-login-loading" role="status">正在加载登录面板…</div>;
}

type SoftWhiteLandingProps = {
  showLogin: boolean;
  onLoginClick: () => void;
  onStartCommerce: () => void;
  onStartExample: (id: LandingStoryId) => void;
  onLoginIntent: () => void;
  onCloseLogin: () => void;
};

function readableTextOn(hex: string): "#071412" | "#FFFFFF" {
  const value = Number.parseInt(hex.slice(1), 16);
  if (!Number.isFinite(value)) return "#FFFFFF";
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return (red * 299 + green * 587 + blue * 114) / 1000 > 160 ? "#071412" : "#FFFFFF";
}

function darkenHex(hex: string): string {
  if (!/^#[0-9A-F]{6}$/iu.test(hex)) return "#104C43";
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => Math.max(0, Math.round(((value >> shift) & 255) * 0.72));
  return `#${[channel(16), channel(8), channel(0)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

const navItems = [
  ["带货案例", "swh-industry-scripts"],
  ["宠物动画", "swh-project"],
  ["创作智能体", "swh-production"],
  ["开场改写", "swh-business"],
] as const;

export function SoftWhiteLanding({ showLogin, onStartCommerce, onLoginClick, onStartExample, onLoginIntent, onCloseLogin }: SoftWhiteLandingProps) {
  // The public cover and its dialogs share the selected platform theme.
  // Restore the app's phone-only palette as soon as this route unmounts.
  useLayoutEffect(() => {
    const phone = window.matchMedia(PHONE_VIEWPORT);
    const root = document.documentElement;
    const showPlatformColors = () => root.removeAttribute("data-phone-soft-white");
    showPlatformColors();
    phone.addEventListener("change", showPlatformColors);
    return () => {
      phone.removeEventListener("change", showPlatformColors);
      root.toggleAttribute("data-phone-soft-white", phone.matches);
    };
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerRetained, setDrawerRetained] = useState(false);
  useEffect(() => {
    if (showLogin) {
      setDrawerRetained(true);
      return;
    }
    if (!drawerRetained) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const duration = motion.matches ? 0 : 190;
    const timer = window.setTimeout(() => setDrawerRetained(false), duration);
    return () => window.clearTimeout(timer);
  }, [showLogin, drawerRetained]);
  const headerRef = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, [menuOpen]);
  const platformBranding = usePlatformBranding();
  const platformName = platformBranding.brand.name
    || (platformBranding.displayScope === "white_label" ? "品牌服务" : "自媒体操盘手");
  const platformSlogan = platformBranding.brand.slogan || "AI 内容经营系统";
  const platformLogoUrl = platformBrandLogoUrl(platformBranding, "square");
  const primaryContactQr = platformBrandAssetUrl(platformBranding, "contact_wechat_qr_primary");
  const secondaryContactQr = platformBrandAssetUrl(platformBranding, "contact_wechat_qr_secondary");
  const primary = /^#[0-9A-F]{6}$/iu.test(platformBranding.brand.colors.primary)
    ? platformBranding.brand.colors.primary
    : "#17675A";
  const accent = /^#[0-9A-F]{6}$/iu.test(platformBranding.brand.colors.accent)
    ? platformBranding.brand.colors.accent
    : "#2F80FF";
  const brandStyle = {
    "--swh-jade": primary,
    "--swh-jade-dark": darkenHex(primary),
    "--swh-proof-bg": darkenHex(primary),
    "--swh-on-jade": readableTextOn(primary),
    "--swh-title-start": primary,
    "--swh-title-end": accent,
  } as CSSProperties;
  const homeRef = useRef<HTMLDivElement>(null);
  const [activePanel, setActivePanel] = useState("swh-top");
  useEffect(() => {
    const home = homeRef.current;
    if (!home) return;
    const panels = Array.from(home.querySelectorAll("[data-swh-panel]"));
    let observer: IntersectionObserver;
    const sync = () => {
      observer?.disconnect();
      const edge = Math.floor(home.clientHeight * .48);
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) setActivePanel(entry.target.id);
      }, { root: home, rootMargin: `-${edge}px 0px` });
      panels.forEach(panel => observer.observe(panel));
    };
    // Start the sequence on each fresh visit. A one-pixel inset excludes the
    // adjacent snap panel and the strip behind the sticky header.
    const onScreen = new Set<Element>();
    const timers = new Map<Element, number>();
    let entrance: IntersectionObserver;
    const reset = (panel: Element) => {
      window.clearTimeout(timers.get(panel));
      timers.delete(panel);
      panel.removeAttribute("data-onstage");
    };
    const watchScenes = () => {
      entrance?.disconnect();
      const inset = Math.ceil(headerRef.current?.getBoundingClientRect().height ?? 0) + 1;
      entrance = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) {
            onScreen.delete(target);
            target.removeAttribute("data-inview");
            reset(target);
            continue;
          }
          if (onScreen.has(target)) continue;
          onScreen.add(target);
          target.setAttribute("data-inview", "");
          if (home.dataset.landingMotion !== "on") continue;
          target.setAttribute("data-onstage", "");
          timers.set(target, window.setTimeout(() => reset(target), 1650));
        }
      }, { root: home, rootMargin: `-${inset}px 0px -1px` });
      panels.slice(1).forEach(panel => entrance.observe(panel));
    };
    const resize = new ResizeObserver(() => { sync(); watchScenes(); });
    resize.observe(home);
    return () => {
      resize.disconnect();
      observer?.disconnect();
      entrance?.disconnect();
      panels.forEach(panel => { reset(panel); panel.removeAttribute("data-inview"); });
    };
  }, []);
  const motion = useLandingMotion();
  useLandingPanelWheel(homeRef, showLogin || menuOpen, motion.enabled);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const copyResetRef = useRef<number | null>(null);
  const [wechatCopied, setWechatCopied] = useState(false);
  const [wechatCopyError, setWechatCopyError] = useState(false);
  const [contactQrFailures, setContactQrFailures] = useState<string[]>([]);

  useEffect(() => {
    if (!showLogin) return;
    const home = homeRef.current;
    const dialog = dialogRef.current;
    if (!home || !dialog) return;

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    home.querySelectorAll("video").forEach(video => video.pause());
    const previousOverflowY = home.style.overflowY;
    home.style.overflowY = "hidden";
    const backgroundRegions = Array.from(home.querySelectorAll<HTMLElement>(".lf-header, main"));
    backgroundRegions.forEach((region) => {
      region.setAttribute("inert", "");
      region.setAttribute("aria-hidden", "true");
    });

    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('.public-contact-dialog')) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseLogin();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    (getFocusable()[0] || dialog).focus({ preventScroll: true });
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      backgroundRegions.forEach((region) => {
        region.removeAttribute("inert");
        region.removeAttribute("aria-hidden");
      });
      home.style.overflowY = previousOverflowY;
      previousFocusRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    };
  }, [onCloseLogin, showLogin]);

  useEffect(() => () => {
    if (copyResetRef.current != null) window.clearTimeout(copyResetRef.current);
  }, []);

  const copyWechat = async () => {
    const value = platformBranding.brand.contact?.wechat?.trim();
    if (!value) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      const field = document.createElement("textarea");
      field.value = value;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      try { copied = document.execCommand("copy"); } catch { copied = false; }
      finally { field.remove(); }
    }
    setWechatCopied(copied);
    setWechatCopyError(!copied);
    if (copyResetRef.current != null) window.clearTimeout(copyResetRef.current);
    copyResetRef.current = window.setTimeout(() => setWechatCopied(false), 1_600);
  };

  const scrollTo = (id: string) => {
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: motion.enabled ? "smooth" : "instant", block: "start" });
  };

  return (
    <div ref={homeRef} className="soft-white-home lf-home" style={brandStyle} data-testid="soft-white-premium-home" data-theme-synced-home="true" data-landing-version="v2" data-hero-visible={activePanel === "swh-top" && !showLogin} data-landing-motion={motion.enabled ? "on" : "off"}>
      <form hidden id="swh-start" action="/" method="get" onSubmit={event => {
        event.preventDefault();
        setMenuOpen(false);
        onLoginClick();
      }}>
        <input type="hidden" name="login" value="1" />
      </form>
      <header ref={headerRef} className="lf-header" data-menu-open={menuOpen}>
        <a className="lf-brand" href="#swh-top" onClick={event => { event.preventDefault(); scrollTo("swh-top"); }} aria-label={`${platformName}首页`}>
          <span className="lf-brand-mark">{platformLogoUrl
            ? <img src={platformLogoUrl} alt="" onError={(event) => handlePlatformBrandLogoError(event, platformBranding)} />
            : <span aria-hidden="true">{platformName.slice(0, 1)}</span>}</span>
          <span><strong>{platformName}</strong><small>{platformSlogan}</small></span>
        </a>
        <nav id="swh-site-navigation" className="lf-nav" aria-label="首页导航">
          {navItems.map(([label, id]) => <button key={id} type="button" aria-current={activePanel === id ? "location" : undefined} onClick={() => scrollTo(id)}>{label}</button>)}
        </nav>
        <div className="lf-header-actions">
          <button ref={menuButton} type="button" className="lf-menu-toggle" aria-label="首页栏目" aria-expanded={menuOpen} aria-controls="swh-site-navigation" onClick={() => setMenuOpen(open => !open)}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <UserThemeSwitcher />
          <BrandContactButton className="lf-contact-entry"><span className="lf-contact-label">联系我们</span></BrandContactButton>
          <button className="lf-login-button" type="submit" form="swh-start" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录平台 <ArrowRight size={15} /></button>
        </div>
      </header>

      <main className="lf-main">
        <OrbitalStage motion={motion} suspended={showLogin} onLoginIntent={onLoginIntent} onExample={() => scrollTo("swh-industry-scripts")} />
        <LandingIndustryScripts onCreate={onStartCommerce} animate={motion.enabled} suspended={showLogin || menuOpen} />
        <ProjectPreview animate={motion.enabled} suspended={showLogin || menuOpen} onStartExample={onStartExample} onNext={() => scrollTo("swh-production")} />
        <CreatorAgents onCompare={() => scrollTo("swh-business")} />
        <OpeningComparison onStartCommerce={onStartCommerce} onLogin={onLoginClick} />
        <section className="lf-panel lf-contact" id="swh-contact" data-swh-panel>
          <div className="lf-wrap">
            <div className="lf-end">
              <h2><span className="lf-clause">把你的经验，</span><span className="lf-clause lf-color">讲给需要的人。</span></h2>
              <p data-rise="copy">登录后，选一位行业智能体，用手头的素材写出第一版脚本。</p>
              <button type="submit" form="swh-start" className="lf-action" data-rise="aside" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录开始创作 <ArrowRight size={18} /></button>
            </div>
            <footer data-rise="last" className="lf-support" id="swh-footer">
              <div className="lf-contact-copy">
                <h3>联系我们</h3>
                <p>{primaryContactQr || secondaryContactQr || platformBranding.brand.contact?.wechat || platformBranding.brand.contact?.phone || platformBranding.brand.contact?.email ? '咨询智能体选择、素材准备或使用问题。' : '暂未提供公开联系方式，请稍后再试。'}</p>
                <div className="lf-contact-list">
                  {platformBranding.brand.contact?.name && <span><MessageCircle size={17} /><small>联系人</small><strong>{platformBranding.brand.contact.name}</strong></span>}
                  {platformBranding.brand.contact?.wechat && <span><QrCode size={17} /><small>微信</small><strong>{platformBranding.brand.contact.wechat}</strong></span>}
                  {platformBranding.brand.contact?.phone && <span><Phone size={17} /><small>电话</small><strong>{platformBranding.brand.contact.phone}</strong></span>}
                  {platformBranding.brand.contact?.email && <span><Mail size={17} /><small>邮箱</small><strong>{platformBranding.brand.contact.email}</strong></span>}
                </div>
                {platformBranding.brand.contact?.wechat && <button type="button" className="lf-contact-copy-button" onClick={() => void copyWechat()}><Copy size={15} />{wechatCopied ? "已复制微信号" : "复制微信号"}</button>}
                {wechatCopyError && <p role="status">未能复制，请选中微信号手动复制。</p>}
                <button type="button" className="lf-footer-top" onClick={() => scrollTo("swh-top")}>
                  返回顶部 <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="lf-contact-visual" aria-label="联系二维码">
                {(primaryContactQr || secondaryContactQr) && <p className="lf-contact-qr-instruction"><QrCode size={17} aria-hidden="true" />微信扫码或点击查看</p>}
                {primaryContactQr || secondaryContactQr ? <div className="lf-contact-qr-grid" data-single={!(primaryContactQr && secondaryContactQr)}>
                  {primaryContactQr && <figure>{contactQrFailures.includes(primaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="lf-contact-qr-open"><img src={primaryContactQr} alt="微信联系二维码 1" onError={() => setContactQrFailures(items => [...items, primaryContactQr])} /></BrandContactButton>}<figcaption>{platformBranding.brand.contact?.name || "平台客服"}</figcaption></figure>}
                  {secondaryContactQr && <figure>{contactQrFailures.includes(secondaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="lf-contact-qr-open"><img src={secondaryContactQr} alt="微信联系二维码 2" onError={() => setContactQrFailures(items => [...items, secondaryContactQr])} /></BrandContactButton>}<figcaption>备用联系方式</figcaption></figure>}
                </div> : <div className="lf-contact-placeholder"><QrCode size={48} /><strong>联系支持</strong><span>暂无可用二维码</span></div>}
              </div>
            </footer>
          </div>
        </section>
      </main>

      {(showLogin || drawerRetained) && <>
        <button type="button" className="swh-login-backdrop" data-state={showLogin ? "open" : "closed"} aria-hidden="true" tabIndex={-1} onClick={onCloseLogin} />
        <aside ref={dialogRef} className="swh-login-drawer" data-testid="landing-login-drawer"
          data-state={showLogin ? "open" : "closed"} inert={!showLogin} aria-hidden={!showLogin}
          role="dialog" aria-modal={showLogin} aria-labelledby="swh-login-title" aria-describedby="swh-login-description" tabIndex={-1}>
          <button type="button" className="swh-login-close" aria-label="关闭登录面板" onClick={onCloseLogin}><X size={19} /></button>
          <div className="swh-login-intro">
            <div className="swh-login-illustration" aria-hidden="true">
              <Image src={loginArtwork} alt="" unoptimized decoding="async" />
            </div>
            <h2 id="swh-login-title">回到{platformBranding.brand.shortName || platformName}</h2><p id="swh-login-description">{platformBranding.brand.welcomeMessage || "继续你的项目、任务与作品记录。"}</p></div>
          <FeatureErrorBoundary moduleName="登录面板" variant="inline">
            <DrawerLogin />
          </FeatureErrorBoundary>
        </aside>
      </>}
    </div>
  );
}

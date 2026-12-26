"use client";

import Image from "next/image";
import heroFilmFrame from "@/assets/landing/editorial/hero-output.webp";
import liveRouteShot from "@/assets/landing/editorial/method-presenter.webp";
import { LandingIndustryScripts } from "./landing-industry-scripts";
import { OrbitalStage, useLandingMotion } from "./orbital-stage";
import { useLandingPanelWheel } from "./use-landing-panel-wheel";
import { RIDER_COPY } from "@/lib/landing-example";
import heroStoryboard from "@/assets/landing/editorial/hero-cycle-board.webp";
import loginArtwork from "@/assets/landing/creator-desk.webp";
import merchantWorkflow from "@/assets/landing/editorial/audience-brand-studio.webp";
import nativeShot from "@/assets/landing/editorial/method-speaker.webp";
import animationShot from "@/assets/landing/editorial/method-kite.webp";
import creatorWorkflow from "@/assets/landing/editorial/audience-creators.webp";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  Database,
  Images,
  Mail,
  MessageCircle,
  Menu,
  Mic2,
  PenLine,
  Phone,
  QrCode,
  ScanSearch,
  Sparkles,
  Users,
  Video,
  Plus,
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
  onStartExample: () => void;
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

const projectExampleSteps = [
  {
    number: "01",
    phase: "输入",
    title: "写下你脑海里的画面",
    detail: "雨刚停，一位穿红衣的骑手冲过隧道。路面的倒影从冷蓝变成亮红。",
    outcome: "把人物、地点和光线写清楚",
  },
  {
    number: "02",
    phase: "分镜",
    title: "把骑行过程拆成三个镜头",
    detail: "先拍车轮驶过积水，再从背后跟拍骑手转弯，最后拉远，露出整条隧道。",
    outcome: "分镜图和提示词可送到视频创作台",
  },
  {
    number: "03",
    phase: "成片",
    title: "对照分镜检查动作和颜色",
    detail: "预览骑手穿过光带的画面，检查转弯是否连贯。下载满意的片段，再到剪辑台调整顺序和时长。",
    outcome: "在作品历史里找回已保存的视频",
  },
] as const;

const productionModes = [
  {
    icon: Users,
    title: "真人表达",
    image: liveRouteShot,
    imageAlt: "暖阳照进工作室，身着深绿衬衫的创作者面对相机微笑",
    purpose: "用一段真实演示，讲清自己的经验。",
    audience: "个人 IP、知识讲解与品牌创作者",
    delivery: "账号策略、口播脚本、镜头提示与产品演示",
    flow: ["确定表达", "完成脚本", "辅助拍摄"],
  },
  {
    icon: Clapperboard,
    title: "动画叙事",
    image: animationShot,
    imageAlt: "定格动画里的小孩穿着雨衣跑上纸艺山坡，追一只红色风筝",
    purpose: "让角色带着观众走进故事。",
    audience: "知识故事、青少年内容与剧情账号",
    delivery: "角色设定、故事节拍、分镜提示与配音方案",
    flow: ["设定角色", "拆解分镜", "生成镜头"],
  },
  {
    icon: Sparkles,
    title: "AI 原生视频",
    image: nativeShot,
    imageAlt: "薄荷绿音箱悬在一圈水花中央的商品广告示意",
    purpose: "给商品造出实拍难以完成的镜头。",
    audience: "商品展示、创意广告与批量内容",
    delivery: "参考素材、画面提示词、生成片段与配音",
    flow: ["绑定素材", "选择模型", "生成视频"],
  },
] as const;

const platformModules = [
  ["对标洞察", ScanSearch],
  ["智能体协作", Bot],
  ["选题脚本", PenLine],
  ["封面生图", Images],
  ["分镜视频", Video],
  ["声音制作", Mic2],
  ["作品历史", Database],
] as const;

const navItems = [
  ["创作流程", "swh-project"],
  ["制作方式", "swh-production"],
  ["脚本案例", "swh-industry-scripts"],
  ["适合谁", "swh-business"],
] as const;

function ProjectPreview({ onStartExample }: Pick<SoftWhiteLandingProps, "onStartExample">) {
  const [step, setStep] = useState(0);
  const current = projectExampleSteps[step];
  return (
    <section className="lf-panel lf-project" id="swh-project" data-swh-panel aria-labelledby="lf-story">
      <div className="lf-wrap">
        <div className="lf-split">
          <figure className="lf-reel" data-testid="landing-project-art">
            <Image key={step} src={step === 1 ? heroStoryboard : heroFilmFrame} alt={step === 1 ? "雨夜骑行的镜头参考和分镜草图" : "红衣骑手穿过隧道的光带"}
              sizes="(max-width: 760px) 92vw, (max-width: 1600px) 49vw, 820px" />
            {step === 0 && <blockquote>{RIDER_COPY.split("\n").map(line => <p key={line}>{line}</p>)}</blockquote>}
            <figcaption>雨夜骑行 <span>{["原文", "分镜草图", "成片画面"][step]}</span></figcaption>
          </figure>
          <div>
            <p className="lf-label"><i aria-hidden="true" />创作流程</p>
            <h2 id="lf-story">雨夜骑行，拍出速度感</h2>
            <div className="lf-options" role="group" aria-label="选择创作阶段">
              {projectExampleSteps.map(({ number, phase }, index) =>
                <button type="button" key={phase} aria-pressed={step === index} aria-controls="swh-project-outcome" onClick={() => setStep(index)}>
                  <small>{number}</small>{phase}
                </button>)}
            </div>
            <div id="swh-project-outcome" aria-live="polite">
              <h3>{current.title}</h3>
              <p>{current.detail}</p>
              <span><Check size={15} />{current.outcome}</span>
            </div>
            <button className="lf-link" type="button" onClick={onStartExample}>用案例开始排版 <ArrowRight size={17} /></button>
          </div>
        </div>
        <ul className="lf-modules" id="swh-modules" aria-label="创作工具">
          {platformModules.map(([label, Icon]) => <li key={label}><Icon size={18} />{label}</li>)}
        </ul>
      </div>
    </section>
  );
}

function Production() {
  const [open, setOpen] = useState<number | null>(null);
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cards = gallery.current;
    if (!cards || !("IntersectionObserver" in window)) return;
    const root = cards.closest(".lf-home");
    const inset = root?.querySelector("header")?.offsetHeight ?? 0;
    // Cards share a row on desktop, but enter the viewport separately on phones.
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.intersectionRatio >= .35) entry.target.setAttribute("data-in-view", "");
        else if (!entry.isIntersecting) entry.target.removeAttribute("data-in-view");
      }
    }, { root, rootMargin: `-${inset}px 0px 0px`, threshold: [0, .35] });
    for (const button of cards.children) observer.observe(button);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="lf-panel lf-production" id="swh-production" data-swh-panel aria-labelledby="lf-method">
      <div className="lf-wrap">
        <p className="lf-label"><i aria-hidden="true" />制作方式</p>
        <h2 id="lf-method">找到适合你的拍法</h2>
        <div ref={gallery} className="lf-triptych">
          {productionModes.map(({ icon: Icon, title, image, imageAlt, purpose, audience, delivery, flow }, index) =>
            <button type="button" key={title} aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}
              onPointerMove={event => {
                if (event.pointerType !== "mouse") return;
                const card = event.currentTarget;
                const rect = card.getBoundingClientRect();
                card.style.setProperty("--spot-x", (event.clientX - rect.left) + "px");
                card.style.setProperty("--spot-y", (event.clientY - rect.top) + "px");
              }}>
              <Image src={image} alt={imageAlt} unoptimized
                onLoad={event => event.currentTarget.setAttribute("data-ready", "")} />
              <span className="lf-toggle"><Plus size={20} /></span>
              <span className="lf-method-copy">
                <Icon size={25} />
                <strong>{title}</strong>
                <span>{purpose}</span>
                <span className="lf-detail" aria-hidden={open !== index}>
                  <span>
                    <span>{audience}</span>
                    <span>{delivery}</span>
                    <b>{flow.join(" → ")}</b>
                  </span>
                </span>
              </span>
            </button>)}
        </div>
      </div>
    </section>
  );
}

const scenarios = [
  {
    label: "创作者与内容团队",
    title: "把这一期拍成一个系列",
    body: "挑好一个选题，先写口播，再给每句话配上镜头。下一期开拍时，从作品历史找回上次的封面和素材，延续熟悉的风格。",
    image: creatorWorkflow, alt: "创作者在桌上排列一组山间旅拍的照片",
    steps: ["确定选题", "撰写脚本", "制作分镜", "复用素材"],
  },
  {
    label: "品牌与电商团队",
    title: "一件商品，拍出不同角度",
    body: "一件风衣，上班穿什么样，遇到风又是什么样？从顾客的问题出发，先拍全身穿搭，再补上衣料和走动的细节。",
    image: merchantWorkflow, alt: "服装团队在摄影棚里拍摄风衣上身效果",
    steps: ["整理问题", "选择商品图", "设计场景", "对比成片"],
  },
];

function Audience() {
  const [choice, setChoice] = useState(0);
  const item = scenarios[choice];
  return (
    <section className="lf-panel lf-audience" id="swh-business" data-swh-panel aria-labelledby="lf-for">
      <div className="lf-wrap lf-split">
        <div>
          <p className="lf-label"><i aria-hidden="true" />适合谁</p>
          <div className="lf-options" role="group" aria-label="选择创作场景">
            {scenarios.map(({ label }, index) => <button type="button" key={label} aria-pressed={choice === index} onClick={() => setChoice(index)}>{label}</button>)}
          </div>
          <div aria-live="polite">
            <h2 id="lf-for">{item.title}</h2>
            <p>{item.body}</p>
            <ol>{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
          </div>
        </div>
        <figure><Image key={choice} src={item.image} alt={item.alt} sizes="(max-width: 760px) 92vw, (max-width: 1600px) 46vw, 790px" /></figure>
      </div>
    </section>
  );
}

export function SoftWhiteLanding({ showLogin, onLoginClick, onStartExample, onLoginIntent, onCloseLogin }: SoftWhiteLandingProps) {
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
    <div ref={homeRef} className="soft-white-home lf-home" style={brandStyle} data-testid="soft-white-premium-home" data-theme-synced-home="true" data-landing-version="v2" data-landing-motion={motion.enabled ? "on" : "off"}>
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
          {navItems.map(([label, id]) => <button key={id} type="button" onClick={() => scrollTo(id)}>{label}</button>)}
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
        <OrbitalStage motion={motion} suspended={showLogin} onLoginIntent={onLoginIntent} onExample={() => scrollTo("swh-project")} />
        <ProjectPreview onStartExample={onStartExample} />
        <Production />
        <LandingIndustryScripts />
        <Audience />
        <section className="lf-panel lf-contact" id="swh-contact" data-swh-panel>
          <div className="lf-wrap">
            <div className="lf-end">
              <p className="lf-label"><i aria-hidden="true" />开始创作</p>
              <h2>下一帧，由你来写</h2>
              <button type="submit" form="swh-start" className="lf-action" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录开始创作 <ArrowRight size={18} /></button>
            </div>
            <div className="lf-support">
              <div className="lf-contact-copy">
                <h3>联系我们</h3>
                <p>{primaryContactQr || secondaryContactQr || platformBranding.brand.contact?.wechat || platformBranding.brand.contact?.phone || platformBranding.brand.contact?.email ? '遇到问题时，附上项目名称或截图，方便我们帮你排查。' : '暂未提供公开联系方式，请稍后再试。'}</p>
                <div className="lf-contact-list">
                  {platformBranding.brand.contact?.name && <span><MessageCircle size={17} /><small>联系人</small><strong>{platformBranding.brand.contact.name}</strong></span>}
                  {platformBranding.brand.contact?.wechat && <span><QrCode size={17} /><small>微信</small><strong>{platformBranding.brand.contact.wechat}</strong></span>}
                  {platformBranding.brand.contact?.phone && <span><Phone size={17} /><small>电话</small><strong>{platformBranding.brand.contact.phone}</strong></span>}
                  {platformBranding.brand.contact?.email && <span><Mail size={17} /><small>邮箱</small><strong>{platformBranding.brand.contact.email}</strong></span>}
                </div>
                {platformBranding.brand.contact?.wechat && <button type="button" className="lf-contact-copy-button" onClick={() => void copyWechat()}><Copy size={15} />{wechatCopied ? "已复制微信号" : "复制微信号"}</button>}
                {wechatCopyError && <p role="status">未能复制，请选中微信号手动复制。</p>}
              </div>
              <div className="lf-contact-visual" aria-label="联系二维码">
                {(primaryContactQr || secondaryContactQr) && <p className="lf-contact-qr-instruction"><QrCode size={17} aria-hidden="true" />微信扫码，或点击查看联系方式</p>}
                {primaryContactQr || secondaryContactQr ? <div className="lf-contact-qr-grid" data-single={!(primaryContactQr && secondaryContactQr)}>
                  {primaryContactQr && <figure>{contactQrFailures.includes(primaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="lf-contact-qr-open"><img src={primaryContactQr} alt="微信联系二维码 1" onError={() => setContactQrFailures(items => [...items, primaryContactQr])} /></BrandContactButton>}<figcaption>{platformBranding.brand.contact?.name || "平台客服"}</figcaption></figure>}
                  {secondaryContactQr && <figure>{contactQrFailures.includes(secondaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="lf-contact-qr-open"><img src={secondaryContactQr} alt="微信联系二维码 2" onError={() => setContactQrFailures(items => [...items, secondaryContactQr])} /></BrandContactButton>}<figcaption>备用联系方式</figcaption></figure>}
                </div> : <div className="lf-contact-placeholder"><QrCode size={48} /><strong>联系支持</strong><span>暂无可用二维码</span></div>}
              </div>
            </div>
            <footer className="lf-footer" id="swh-footer">
              <div className="lf-footer-brand">
                {platformLogoUrl && <img src={platformLogoUrl} alt="" loading="lazy" onError={event => handlePlatformBrandLogoError(event, platformBranding)} />}
                <div><strong>{platformName}</strong><span>{platformSlogan}</span></div>
              </div>
              <nav aria-label="页尾导航">
                {navItems.map(([label, id]) => <button type="button" key={id} onClick={() => scrollTo(id)}>{label}</button>)}
              </nav>
              <button type="button" className="lf-footer-top" onClick={() => scrollTo("swh-top")}>
                返回顶部 <ChevronDown size={17} aria-hidden="true" />
              </button>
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

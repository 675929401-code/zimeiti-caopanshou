"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import heroFilmFrame from "@/assets/landing/editorial/hero-output.webp";
import liveRouteShot from "@/assets/landing/editorial/route-window-light.webp";
import loginCover from "@/assets/landing/mobile-creator-cover.webp";
import { LandingIndustryScripts } from "./landing-industry-scripts";
import { useLandingPanelWheel } from "./use-landing-panel-wheel";
import heroStoryboard from "@/assets/landing/editorial/hero-cycle-board.webp";
import projectWalk from "@/assets/landing/editorial/case-city-walk.webp";
import loginArtwork from "@/assets/landing/creator-desk.webp";
import merchantWorkflow from "@/assets/landing/editorial/audience-brand-studio.webp";
import nativeShot from "@/assets/landing/editorial/route-generated.webp";
import animationShot from "@/assets/landing/editorial/route-animation-kite.webp";
import creatorWorkflow from "@/assets/landing/editorial/audience-creators.webp";
import { usePhoneViewport } from "@/hooks/use-phone-viewport";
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
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { UserThemeSwitcher } from "@/components/user-theme-switcher";
import { PrismaticScene } from "./prismatic-scene";
import { BrandContactButton } from "@/components/brand-contact-panel";
import { FeatureErrorBoundary } from "@/components/feature-error-boundary";
import { handlePlatformBrandLogoError, platformBrandAssetUrl, platformBrandLogoUrl, usePlatformBranding } from "@/hooks/use-platform-branding";
import "./soft-white-landing.css";
import "./operating-home-v2.css";
import "./landing-login-themes.css";
import "./landing-spatial.css";
import "./landing-editorial.css";
import "./landing-continuity.css";
import "./landing-sections.css";

const LoginForm = dynamic(() => import("@/components/login-form").then(module => ({ default: module.LoginForm })), {
  ssr: false,
  loading: () => <div className="swh-login-loading" role="status">正在加载登录面板…</div>,
});

type SoftWhiteLandingProps = {
  showLogin: boolean;
  onLoginClick: () => void;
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
    title: "从路线素材里挑一个拍摄角度",
    detail: "把滨水步道的路书、沿途机位和参考作品收进同一个项目，先定这条视频讲什么。",
    artifacts: ["路线素材", "受众与拍摄角度", "3 个可拍选题"],
    outcome: "得到 3 个可拍选题",
  },
  {
    number: "02",
    phase: "制作",
    title: "从选题推进到镜头",
    detail: "用天桥开场、沿河跟拍和终点眺望，把一条路线口播拆成现场能拍的镜头。",
    artifacts: ["口播脚本", "封面方向", "镜头清单"],
    outcome: "形成一份可制作的素材包",
  },
  {
    number: "03",
    phase: "交付",
    title: "让成片能继续使用",
    detail: "配音、视频任务和下载结果回到作品历史。",
    artifacts: ["配音文件", "成片与封面", "作品历史"],
    outcome: "下次从已有资产继续",
  },
] as const;

const productionModes = [
  {
    icon: Users,
    title: "真人表达",
    image: liveRouteShot,
    imageAlt: "创作者用白色反光板给窗边的人像补光，展示实拍手法",
    purpose: "把经验讲具体，让观众看见可信的人。",
    audience: "个人 IP、知识讲解与品牌创作者",
    delivery: "账号策略、口播脚本、镜头提示与产品演示",
    flow: ["确定表达", "完成脚本", "辅助拍摄"],
  },
  {
    icon: Clapperboard,
    title: "动画叙事",
    image: animationShot,
    imageAlt: "定格动画里的小孩穿着雨衣跑上纸艺山坡，追一只红色风筝",
    purpose: "用角色的行动把一个故事讲明白。",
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
    delivery: "素材绑定、提示词、生图视频、配音与任务记录",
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
  ["生产路线", "swh-production"],
  ["制作案例", "swh-industry-scripts"],
  ["适合谁", "swh-business"],
] as const;

const heroPhrases = ["推进到完整成片", "沉淀为可用资产", "让内容持续生长"] as const;

function HeroHeadline({ paused }: { paused: boolean }) {
  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference) and (min-width: 641px)");
    let timer = 0;
    function syncRotation() {
      window.clearInterval(timer);
      if (motion.matches && !document.hidden && !paused) {
        timer = window.setInterval(() => setPhraseIndex(index => (index + 1) % heroPhrases.length), 6200);
      }
    }

    motion.addEventListener("change", syncRotation);
    document.addEventListener("visibilitychange", syncRotation);
    syncRotation();
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", syncRotation);
      document.removeEventListener("visibilitychange", syncRotation);
    };
  }, [paused]);

  return (
    <span className="swh-title-line swh-title-accent" data-testid="swh-typewriter" data-full-text={heroPhrases[phraseIndex]}>
      <span key={phraseIndex} className="swh-hero-phrase" aria-hidden="true">{heroPhrases[phraseIndex]}</span>
      <span className="sr-only">{heroPhrases.join("，")}</span>
    </span>
  );
}

function ProjectPreview() {
  const [step, setStep] = useState({ index: 0, expanded: true });
  const current = projectExampleSteps[step.index];

  return (
    <div className="swh-loop-float-shell" data-testid="swh-project-card-motion">
      <div className="swh-loop swh-prism-panel" aria-label="内容项目推进示例">
        <div className="swh-project-reel-copy">
          <div className="swh-loop-heading swh-preview-heading">
            <div className="swh-preview-copy">
              <div className="swh-loop-kicker"><span aria-hidden="true" /><strong>项目示例</strong></div>
              <strong>一条城市漫游视频，怎么走到交付</strong>
              <p>用一段滨水步道，走完从路线选题到成片归档。</p>
            </div>
          </div>
          <ol className="swh-project-example">
            {projectExampleSteps.map(({ number, phase }, index) => (
              <li key={number}>
                <button type="button" className="swh-example-trigger"
                  aria-expanded={step.expanded && step.index === index}
                  aria-controls="swh-project-outcome"
                  onClick={() => setStep(previous => ({
                    index,
                    expanded: index !== previous.index || !previous.expanded,
                  }))}>
                  <span>{phase}</span><ChevronDown size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <div id="swh-project-outcome" className="swh-project-outcome" data-expanded={step.expanded} inert={!step.expanded}>
            <div className="swh-project-outcome-clip" aria-live="polite">
              <div key={current.phase} className="swh-project-outcome-card">
                <strong>{current.title}</strong>
                <p>{current.detail}</p>
                <span className="swh-example-outcome"><Check size={14} aria-hidden="true" />{current.outcome}</span>
                <ul className="swh-project-assets" aria-label={current.phase + "阶段示例产物"}>
                  {current.artifacts.map(artifact => <li key={artifact}>{artifact}</li>)}
                </ul>
              </div>
            </div>
          </div>
        </div>
        <div className="swh-project-visual">
          <figure className="swh-project-reel-art" data-testid="landing-project-art">
            <Image src={projectWalk} alt="两位背包客沿城市滨水步道前行" sizes="(max-width: 820px) 85vw, (max-width: 1500px) 43vw, 670px" />
            <figcaption>示例项目 · 滨水步道漫游</figcaption>
          </figure>
        </div>
      </div>
    </div>
  );
}

export function SoftWhiteLanding({ showLogin, onLoginClick, onLoginIntent, onCloseLogin }: SoftWhiteLandingProps) {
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
  const phone = usePhoneViewport();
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
  useLandingPanelWheel(homeRef, showLogin);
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
    const backgroundRegions = Array.from(home.querySelectorAll<HTMLElement>(".swh-header, main, .swh-footer, .phone-login-cover"));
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

  useEffect(() => {
    const home = homeRef.current;
    if (!home) return;

    const targets = Array.from(home.querySelectorAll<HTMLElement>("[data-swh-reveal]"));
    home.classList.add("swh-motion-ready");

    if (!("IntersectionObserver" in window)) {
      targets.forEach((target) => target.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { root: home, rootMargin: "0px 0px -9%", threshold: 0.1 });

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [phone]);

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
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  return (
    <div ref={homeRef} className="soft-white-home" style={brandStyle} data-testid="soft-white-premium-home" data-theme-synced-home="true" data-landing-version="v2">
      <section className="phone-login-cover" aria-labelledby="phone-cover-name">
        <div className="phone-login-illustration" aria-hidden="true">
          <Image src={loginCover} alt="" unoptimized decoding="async" />
        </div>
        <div className="phone-login-brand">
          <span className="phone-login-mark">{platformLogoUrl
            ? <img src={platformLogoUrl} alt="" onError={event => handlePlatformBrandLogoError(event, platformBranding)} />
            : <Bot size={36} aria-hidden="true" />}</span>
          <h1 id="phone-cover-name">{platformName}</h1>
          <p>登录应用广场，找到你的智能体。</p>
        </div>
        <button type="button" onClick={onLoginClick}>登录平台 <ArrowRight size={18} aria-hidden="true" /></button>
      </section>
      {!phone && <>
      <PrismaticScene paused={showLogin} />
      <header ref={headerRef} className="swh-header" data-menu-open={menuOpen}>
        <a className="swh-brand" href="#swh-top" aria-label={`${platformName}首页`}>
          <span className="swh-brand-mark">{platformLogoUrl
            ? <img src={platformLogoUrl} alt="" onError={(event) => handlePlatformBrandLogoError(event, platformBranding)} />
            : <span aria-hidden="true">{platformName.slice(0, 1)}</span>}</span>
          <span><strong>{platformName}</strong><small>{platformSlogan}</small></span>
        </a>
        <nav id="swh-site-navigation" className="swh-nav" aria-label="首页导航">
          {navItems.map(([label, id]) => <button key={id} onClick={() => { setMenuOpen(false); scrollTo(id); }}>{label}</button>)}
        </nav>
        <div className="swh-header-actions">
          <button ref={menuButton} type="button" className="swh-menu-toggle" aria-label="首页栏目" aria-expanded={menuOpen} aria-controls="swh-site-navigation" onClick={() => setMenuOpen(open => !open)}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <UserThemeSwitcher />
          <BrandContactButton className="swh-contact-entry"><span className="swh-contact-label">联系我们</span></BrandContactButton>
          <button className="swh-login-button" onPointerEnter={onLoginIntent} onFocus={onLoginIntent} onClick={() => { setMenuOpen(false); onLoginClick(); }}>登录平台 <ArrowRight size={15} /></button>
        </div>
      </header>

      <main>
        <section className="swh-hero swh-editorial-hero" id="swh-top" data-swh-panel>
          <div className="swh-editorial-shots">
            <div className="swh-reel-shot swh-reel-shot-live" data-testid="landing-creator-shot">
              <Image src={heroFilmFrame} alt="红衣骑手穿过雨夜隧道的成片画面" loading="eager" sizes="(max-width: 1100px) 180px, 286px" />
              <span>成片画面</span>
            </div>
            <div className="swh-reel-shot swh-reel-shot-animation" data-testid="landing-animation-shot">
              <Image src={heroStoryboard} alt="桌上排开的隧道骑行分镜照片和草稿" loading="eager" sizes="(max-width: 1100px) 180px, 300px" />
              <span>分镜准备</span>
            </div>
          </div>
          <div className="swh-hero-copy">
            <h1>
              <span className="swh-title-line">把一个内容想法</span>
              <HeroHeadline paused={showLogin} />
            </h1>
            <p className="swh-lead">从账号定位、选题文案到分镜、配音与视频，在一个平台完成策划与制作。</p>
            <div className="swh-hero-actions">
              <button type="button" className="swh-primary-action" onClick={() => scrollTo("swh-industry-scripts")}>看制作案例 <ArrowRight size={17} /></button>
              <button className="swh-secondary-action" onClick={() => scrollTo("swh-production")}>查看生产系统 <ChevronDown size={17} /></button>
            </div>
            <dl className="swh-facts" aria-label="平台结构">
              <div><dt>1</dt><dd>套项目上下文</dd></div>
              <div><dt>3</dt><dd>种生产路线</dd></div>
              <div><dt>7</dt><dd>个生产环节</dd></div>
            </dl>
          </div>

        </section>

        <section className="swh-section swh-project-panel" id="swh-project" aria-label="项目示例" data-swh-panel>
          <div className="swh-project-reel">
            <ProjectPreview />
          </div>
          <div className="swh-module-rail" id="swh-modules" aria-label="已接入的内容生产模块" data-swh-reveal>
            <div className="swh-module-rail-label"><Workflow size={16} /><span>一套系统，串起七类生产能力</span></div>
            <div className="swh-module-rail-items">
              {platformModules.map(([label, Icon]) => <span key={label}><Icon size={15} />{label}</span>)}
            </div>
          </div>
        </section>

        <section className="swh-section swh-production" id="swh-production" data-swh-reveal data-swh-panel>
          <div className="swh-section-heading swh-heading-row">
            <div><p>三条生产路线</p><h2>选对呈现方式，<span className="swh-section-emphasis">再把每一步做到位</span></h2></div>
            <span>真人适合建立信任，动画擅长承载叙事，AI 原生视频便于快速试验和批量表达。路线各有侧重，素材与任务仍在同一项目里推进。</span>
          </div>
          <div className="swh-production-grid">
            {productionModes.map(({ icon: Icon, title, image, imageAlt, purpose, audience, delivery, flow }) => <article key={title}>
              <div className="swh-production-art">
                <Image src={image} alt={imageAlt} sizes="(max-width: 720px) 85vw, 400px" />
                <span className="swh-production-icon" aria-hidden="true"><Icon size={20} /></span>
              </div>
              <h3>{title}</h3>
              <p className="swh-production-purpose">{purpose}</p>
              <dl><div><dt>适用对象</dt><dd>{audience}</dd></div><div><dt>交付内容</dt><dd>{delivery}</dd></div></dl>
              <div className="swh-production-flow" aria-label={`${title}流程`}>
                {flow.map((step, index) => <span key={step}>{step}{index < flow.length - 1 && <i />}</span>)}
              </div>
            </article>)}
          </div>
        </section>

        <LandingIndustryScripts />

        <section className="swh-section swh-business" id="swh-business" data-swh-reveal data-swh-panel>
          <div className="swh-section-heading swh-heading-row">
            <div><p>适合谁</p><h2>从持续表达，<span className="swh-section-emphasis">到用内容经营生意</span></h2></div>
            <span>创作者关心稳定产出与作品质量，商家关心获客、信任与成交。两类目标，共用一套可持续的内容生产底座。</span>
          </div>
          <div className="swh-business-grid">
            <article>
              <div className="swh-business-art">
                <Image src={creatorWorkflow} alt="内容团队在工作桌上排列连续镜头的照片" sizes="(max-width: 720px) 85vw, 560px" />
              </div>
              <p className="swh-audience-goal">稳定产出作品</p>
              <h3>创作者与内容团队</h3>
              <p>先建立清晰的账号表达，再串联选题、脚本、封面、分镜、声音和视频，把持续更新变成可执行的流程。</p>
              <ul><li>选题持续有来源</li><li>多种内容形态</li><li>项目与作品留痕</li></ul>
            </article>
            <article>
              <div className="swh-business-art">
                <Image src={merchantWorkflow} alt="线上服装品牌团队在摄影棚为风衣拍摄上身效果" sizes="(max-width: 720px) 85vw, 560px" />
              </div>
              <p className="swh-audience-goal">用作品回答客户问题</p>
              <h3>线上品牌与内容电商</h3>
              <p>围绕产品价值与客户问题持续生产内容，让素材、案例、任务和结果在同一项目里反复复用。</p>
              <ul><li>产品与客户洞察</li><li>获客内容持续生产</li><li>素材与案例复用</li></ul>
            </article>
          </div>
        </section>

        <section className="swh-section swh-contact" id="swh-contact" data-swh-reveal data-swh-panel>
          <div className="swh-contact-copy">
            <p className="swh-kicker"><span /> 联系我们</p>
            <h2>项目遇到问题，<br /><span className="swh-section-emphasis">直接联系平台</span></h2>
            <p>{primaryContactQr || secondaryContactQr || platformBranding.brand.contact?.wechat || platformBranding.brand.contact?.phone || platformBranding.brand.contact?.email ? '咨询时可附上项目名称或截图，方便客服了解情况。' : '暂未提供公开联系方式，请稍后再试。'}</p>
            <div className="swh-contact-list">
              {platformBranding.brand.contact?.name && <span><MessageCircle size={17} /><small>联系人</small><strong>{platformBranding.brand.contact.name}</strong></span>}
              {platformBranding.brand.contact?.wechat && <span><QrCode size={17} /><small>微信</small><strong>{platformBranding.brand.contact.wechat}</strong></span>}
              {platformBranding.brand.contact?.phone && <span><Phone size={17} /><small>电话</small><strong>{platformBranding.brand.contact.phone}</strong></span>}
              {platformBranding.brand.contact?.email && <span><Mail size={17} /><small>邮箱</small><strong>{platformBranding.brand.contact.email}</strong></span>}
            </div>
            {platformBranding.brand.contact?.wechat && <button type="button" className="swh-contact-copy-button" onClick={() => void copyWechat()}><Copy size={15} />{wechatCopied ? "已复制微信号" : "复制微信号"}</button>}
            {wechatCopyError && <p role="status">未能复制，请选中微信号手动复制。</p>}
          </div>
          <div className="swh-contact-visual" aria-label="联系二维码">
            {(primaryContactQr || secondaryContactQr) && <p className="swh-contact-qr-instruction"><QrCode size={17} aria-hidden="true" />微信扫码，或点击查看联系方式</p>}
            {primaryContactQr || secondaryContactQr ? <div className="swh-contact-qr-grid" data-single={!(primaryContactQr && secondaryContactQr)}>
              {primaryContactQr && <figure>{contactQrFailures.includes(primaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="swh-contact-qr-open"><img src={primaryContactQr} alt="微信联系二维码 1" onError={() => setContactQrFailures(items => [...items, primaryContactQr])} /></BrandContactButton>}<figcaption>{platformBranding.brand.contact?.name || "平台客服"}</figcaption></figure>}
              {secondaryContactQr && <figure>{contactQrFailures.includes(secondaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="swh-contact-qr-open"><img src={secondaryContactQr} alt="微信联系二维码 2" onError={() => setContactQrFailures(items => [...items, secondaryContactQr])} /></BrandContactButton>}<figcaption>备用联系方式</figcaption></figure>}
            </div> : <div className="swh-contact-placeholder"><QrCode size={48} /><strong>联系支持</strong><span>暂无可用二维码</span></div>}
          </div>
          <footer className="swh-footer" id="swh-footer" data-swh-reveal>
            <div className="swh-footer-brand">
              {platformLogoUrl && <img src={platformLogoUrl} alt="" loading="lazy" onError={event => handlePlatformBrandLogoError(event, platformBranding)} />}
              <div><strong>{platformName}</strong><span>{platformSlogan}</span></div>
            </div>
            <nav aria-label="页尾导航">
              {navItems.map(([label, id]) => <button type="button" key={id} onClick={() => scrollTo(id)}>{label}</button>)}
            </nav>
            <button type="button" className="swh-footer-top" onClick={() => scrollTo("swh-top")}>
              返回顶部 <ChevronDown size={17} aria-hidden="true" />
            </button>
          </footer>
        </section>
      </main>
      </>}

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
            <LoginForm embedded />
          </FeatureErrorBoundary>
        </aside>
      </>}
    </div>
  );
}

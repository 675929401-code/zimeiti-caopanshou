"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import creatorShot from "@/assets/landing/creator-shot.webp";
import liveRouteShot from "@/assets/landing/live-route-demo.webp";
import loginCover from "@/assets/landing/mobile-creator-cover.webp";
import { LandingIndustryScripts } from "./landing-industry-scripts";
import { useLandingPanelWheel } from "./use-landing-panel-wheel";
import bakeryShot from "@/assets/landing/bakery-creator.webp";
import campaignShot from "@/assets/landing/coca-cola-campaign.webp";
import loginArtwork from "@/assets/landing/creator-desk.webp";
import merchantShot from "@/assets/landing/florist-merchant.webp";
import nativeShot from "@/assets/landing/pear-product-shot.webp";
import animationShot from "@/assets/landing/rainy-day-story.webp";
import teamShot from "@/assets/landing/creator-team.webp";
import { usePhoneViewport } from "@/hooks/use-phone-viewport";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  Database,
  Film,
  Images,
  Layers3,
  Mail,
  MessageSquareText,
  MessageCircle,
  Menu,
  Mic2,
  PenLine,
  Phone,
  QrCode,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Store,
  Target,
  Users,
  Video,
  WandSparkles,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { UserThemeSwitcher } from "@/components/user-theme-switcher";
import { PrismaticScene } from "./prismatic-scene";
import { BrandContactButton } from "@/components/brand-contact-panel";
import { handlePlatformBrandLogoError, platformBrandAssetUrl, platformBrandLogoUrl, usePlatformBranding } from "@/hooks/use-platform-branding";
import "./soft-white-landing.css";
import "./operating-home-v2.css";
import "./landing-login-themes.css";
import "./landing-spatial.css";
import "./landing-editorial.css";
import "./landing-continuity.css";

const LoginForm = dynamic(() => import("@/components/login-form").then(module => ({ default: module.LoginForm })), {
  ssr: false,
  loading: () => <div className="swh-login-loading" role="status">正在加载登录面板…</div>,
});

type SoftWhiteLandingProps = {
  showLogin: boolean;
  onLoginClick: () => void;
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
    title: "把“上新”变成选题",
    detail: "商品卖点、到店场景与对标样本先统一到项目里。",
    outcome: "得到 3 个可拍选题",
  },
  {
    number: "02",
    phase: "制作",
    title: "从选题推进到镜头",
    detail: "口播脚本、封面方向和分镜在同一条线上衔接。",
    outcome: "形成一份可制作的素材包",
  },
  {
    number: "03",
    phase: "交付",
    title: "让成片能继续使用",
    detail: "配音、视频任务和下载结果回到作品历史。",
    outcome: "下次从已有资产继续",
  },
] as const;

const valueRows = [
  { icon: Target, problem: "每天从零想选题", solution: "把账号定位、对标样本和用户问题收进同一套策划流程", result: "选题持续有来源" },
  { icon: PenLine, problem: "文案反复改，仍然不够抓人", solution: "用拆解后的内容结构组织钩子、叙事和表达", result: "更快得到可拍脚本" },
  { icon: Film, problem: "想做内容，却受限于出镜和制作", solution: "按内容目标选择真人表达、动画叙事或 AI 原生视频", result: "出片方式更自由" },
  { icon: Layers3, problem: "工具越多，项目越散", solution: "把文案、封面、分镜、配音和视频串进同一个项目", result: "少切换，不丢上下文" },
  { icon: MessageSquareText, problem: "有播放，却接不住后续咨询", solution: "在脚本阶段组织可信信息与清晰的下一步入口", result: "补齐内容承接" },
  { icon: Store, problem: "人手有限，内容还要持续更新", solution: "用可复用的步骤、素材和历史结果维持生产", result: "小团队也能有序推进" },
] as const;

const productionModes = [
  {
    number: "01",
    icon: Users,
    title: "真人表达",
    image: liveRouteShot,
    imageAlt: "家常菜创作者给手机镜头演示一道饭菜",
    audience: "个人 IP、知识讲解与实体商家",
    delivery: "账号策略、口播脚本、镜头提示与产品演示",
    flow: ["确定表达", "完成脚本", "辅助拍摄"],
  },
  {
    number: "02",
    icon: Clapperboard,
    title: "动画叙事",
    image: animationShot,
    imageAlt: "雨天送餐的定格动画场景",
    audience: "宠物科普、知识故事、育儿与剧情账号",
    delivery: "角色设定、故事节拍、分镜提示与配音方案",
    flow: ["设定角色", "拆解分镜", "生成镜头"],
  },
  {
    number: "03",
    icon: Sparkles,
    title: "AI 原生视频",
    image: nativeShot,
    imageAlt: "厨房窗边的梨子果酱广告镜头",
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
  ["为什么选择", "swh-value"],
  ["生产路线", "swh-production"],
  ["行业口播", "swh-industry-scripts"],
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
              <strong>一条上新内容，怎么走到交付</strong>
              <p>以门店新品短视频为例：从卖点、脚本、镜头走到可下载的成片。</p>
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
              </div>
            </div>
          </div>
          <div className="swh-console-stats" aria-label="链路结构">
            <span><small>推进</small><strong>输入一路推进</strong></span>
            <span><small>关联</small><strong>素材不丢上下文</strong></span>
            <span><small>归档</small><strong>交付回到作品历史</strong></span>
          </div>
        </div>
        <div className="swh-project-reel-art" data-testid="landing-project-art">
          <Image src={campaignShot} alt="街角咖啡店窗边的红罐可口可乐和冰饮" sizes="(max-width: 820px) 85vw, 500px" />
        </div>
      </div>
    </div>
  );
}

export function SoftWhiteLanding({ showLogin, onLoginClick, onCloseLogin }: SoftWhiteLandingProps) {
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
          <button className="swh-login-button" onClick={() => { setMenuOpen(false); onLoginClick(); }}>登录平台 <ArrowRight size={15} /></button>
        </div>
      </header>

      <main>
        <section className="swh-hero swh-editorial-hero" id="swh-top" data-swh-panel>
          <div className="swh-editorial-shots">
            <div className="swh-reel-shot swh-reel-shot-live" data-testid="landing-creator-shot">
              <Image src={creatorShot} alt="摄影棚里正在构思镜头的创作者" loading="eager" sizes="(max-width: 1100px) 180px, 286px" />
            </div>
            <div className="swh-reel-shot swh-reel-shot-animation" data-testid="landing-animation-shot">
              <Image src={bakeryShot} alt="面包店创作者用手机拍摄当日甜点" loading="eager" sizes="(max-width: 1100px) 180px, 300px" />
            </div>
          </div>
          <div className="swh-hero-copy">
            <p className="swh-kicker"><span /> AI CONTENT OPERATING SYSTEM</p>
            <h1>
              <span className="swh-title-line">把一个内容想法</span>
              <HeroHeadline paused={showLogin} />
            </h1>
            <p className="swh-lead">从账号定位、选题文案到分镜、配音与视频，在一个平台完成策划与制作。</p>
            <div className="swh-hero-status" aria-label="平台工作方式">
              <span><i /> 策划 · 制作 · 作品历史</span>
            </div>
            <div className="swh-hero-actions">
              <button className="swh-primary-action" onClick={onLoginClick}>启动内容项目 <ArrowRight size={17} /></button>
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

        <section className="swh-section swh-value" id="swh-value" data-swh-reveal data-swh-panel>
          <div className="swh-section-heading">
            <p>WHY ONE SYSTEM · 为什么需要一套系统</p>
            <h2>少一点重复开工，<span className="swh-section-emphasis">多一点持续产出</span></h2>
            <span>让方向、脚本与素材接得上，让下一次创作更省力。</span>
          </div>
          <div className="swh-value-grid">
            {valueRows.map(({ icon: Icon, problem, solution, result }, index) => <article key={problem}>
              <span className="swh-card-index">0{index + 1}</span>
              <Icon size={20} />
              <div><h3>{problem}</h3><p>{solution}</p></div>
              <strong><WandSparkles size={13} />{result}</strong>
            </article>)}
          </div>
        </section>

        <section className="swh-section swh-production" id="swh-production" data-swh-reveal data-swh-panel>
          <div className="swh-section-heading swh-heading-row">
            <div><p>THREE PRODUCTION ROUTES · 三条生产路线</p><h2>选对呈现方式，<span className="swh-section-emphasis">再把每一步做到位</span></h2></div>
            <span>真人适合建立信任，动画擅长承载叙事，AI 原生视频便于快速试验和批量表达。路线各有侧重，素材与任务仍在同一项目里推进。</span>
          </div>
          <div className="swh-production-grid">
            {productionModes.map(({ number, icon: Icon, title, image, imageAlt, audience, delivery, flow }) => <article key={title}>
              <div className="swh-production-art">
                <Image src={image} alt={imageAlt} sizes="(max-width: 720px) 85vw, 400px" />
                <span className="swh-production-icon" aria-hidden="true"><Icon size={20} /></span>
                <div className="swh-production-number" aria-hidden="true">{number}</div>
              </div>
              <h3>{title}</h3>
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
            <div><p>WHO IT SERVES · 为谁而建</p><h2>从持续表达，<span className="swh-section-emphasis">到用内容经营生意</span></h2></div>
            <span>创作者关心稳定产出与作品质量，商家关心获客、信任与成交。两类目标，共用一套可持续的内容生产底座。</span>
          </div>
          <div className="swh-business-grid">
            <article>
              <div className="swh-business-art">
                <Image src={teamShot} alt="内容团队在拍摄现场查看画面" sizes="(max-width: 720px) 85vw, 560px" />
              </div>
              <span className="swh-route-index">ROUTE 01</span><Bot size={25} />
              <h3>创作者与内容团队</h3>
              <p>先建立清晰的账号表达，再串联选题、脚本、封面、分镜、声音和视频，把持续更新变成可执行的流程。</p>
              <ul><li>选题持续有来源</li><li>多种内容形态</li><li>项目与作品留痕</li></ul>
            </article>
            <article>
              <div className="swh-business-art">
                <Image src={merchantShot} alt="花店店主在柜台用手机拍摄包花过程" sizes="(max-width: 720px) 85vw, 560px" />
              </div>
              <span className="swh-route-index">ROUTE 02</span><Store size={25} />
              <h3>实体商家与内容电商</h3>
              <p>围绕产品价值与客户问题持续生产内容，让素材、案例、任务和结果在同一项目里反复复用。</p>
              <ul><li>产品与客户洞察</li><li>获客内容持续生产</li><li>素材与案例复用</li></ul>
            </article>
          </div>
          <div className="swh-proof-bar">
            <ShieldCheck size={22} />
            <div><strong>让每一次创作，都给下一次留下可用资产</strong><span>选题、脚本、素材、任务状态与作品结果留在项目里，下一次从已有积累继续。</span></div>
            <button onClick={onLoginClick}>启动项目 <ArrowRight size={15} /></button>
          </div>
        </section>

        <section className="swh-section swh-contact" id="swh-contact" data-swh-reveal data-swh-panel>
          <div className="swh-contact-copy">
            <p className="swh-kicker"><span /> CONTACT · 联系我们</p>
            <h2>需要帮助时，直接找到对的人</h2>
            <p>{primaryContactQr || secondaryContactQr || platformBranding.brand.contact?.wechat || platformBranding.brand.contact?.phone || platformBranding.brand.contact?.email ? '使用遇到问题，选择方便的方式联系我们。' : '暂未提供公开联系方式，请稍后再试。'}</p>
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
            {primaryContactQr || secondaryContactQr ? <div className="swh-contact-qr-grid">
              {primaryContactQr && <figure>{contactQrFailures.includes(primaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="swh-contact-qr-open"><img src={primaryContactQr} alt="微信联系二维码 1" onError={() => setContactQrFailures(items => [...items, primaryContactQr])} /></BrandContactButton>}<figcaption>{platformBranding.brand.contact?.name || "平台客服"}</figcaption></figure>}
              {secondaryContactQr && <figure>{contactQrFailures.includes(secondaryContactQr) ? <p role="status">二维码暂时无法加载</p> : <BrandContactButton className="swh-contact-qr-open"><img src={secondaryContactQr} alt="微信联系二维码 2" onError={() => setContactQrFailures(items => [...items, secondaryContactQr])} /></BrandContactButton>}<figcaption>备用联系方式</figcaption></figure>}
            </div> : <div className="swh-contact-placeholder"><QrCode size={48} /><strong>联系支持</strong><span>暂无可用二维码</span></div>}
          </div>
          <footer className="swh-footer" id="swh-footer" data-swh-reveal>
            <div><strong>{platformName}</strong><span>{platformBranding.brand.description || "把策略、创作、生产与归档，变成一套持续运转的内容系统。"}</span></div>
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
          <LoginForm embedded />
        </aside>
      </>}
    </div>
  );
}

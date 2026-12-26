import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Pause, Play } from "lucide-react";

const captions = [
  "写下一个念头，让 AI 帮你写成脚本。",
  "把故事拆成分镜，看见每一帧画面。",
  "选一个声音，让角色说出第一句台词。",
  "从作品历史找回镜头，接着上次拍。",
];

function Typewriter({ running, staticText }: { running: boolean; staticText: boolean }) {
  const [text, setText] = useState(captions[0]);
  const cursor = useRef({ line: 0, length: captions[0].length, deleting: true });
  useEffect(() => {
    if (!running) return;
    const head = cursor.current;
    let timer: number;
    const tick = () => {
      head.length += head.deleting ? -1 : 1;
      let next = head.deleting ? 35 : 95;
      if (head.length === 0) {
        head.deleting = false;
        head.line = (head.line + 1) % captions.length;
        next = 170;
      } else if (head.length === captions[head.line].length) {
        head.deleting = true;
        next = 2450;
      }
      setText(captions[head.line].slice(0, head.length));
      timer = window.setTimeout(tick, next);
    };
    timer = window.setTimeout(tick, head.deleting ? 1610 : 95);
    return () => window.clearTimeout(timer);
  }, [running]);

  return <p className="lf-typing">
    <span className="sr-only">{captions.join("")}</span>
    <span aria-hidden="true">{staticText ? captions.find(line => text && line.startsWith(text)) || captions[0] : text}</span>
  </p>;
}

// The disk stays in a fixed plane. Individual stars have height above it
// and different angular speeds, so the bright core never follows the mouse.
const starlight = ["#ffe6ab", "#fffaf3", "#ff9e8e", "#efbaff", "#ffb6d1", "#ffd9ab"];
function createCloud() {
  let seed = 729;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const phase = () => random() * 2 * Math.PI;
  const sprites = starlight.map(color => {
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 80;
    const brush = sprite.getContext("2d");
    if (brush) {
      const halo = brush.createRadialGradient(40, 40, 0, 40, 40, 40);
      halo.addColorStop(0, "#fff");
      halo.addColorStop(.055, "#fff");
      halo.addColorStop(.11, color + "f0");
      halo.addColorStop(.22, color + "65");
      halo.addColorStop(.48, color + "18");
      halo.addColorStop(1, color + "00");
      brush.fillStyle = halo;
      brush.fillRect(0, 0, 80, 80);
    }
    return sprite;
  });
  const sky = Array.from({ length: 1580 }, () => ({
    x: random(), y: random(), color: Math.floor(random() * 5),
    size: random() ** 6, drift: random(), phase: phase(),
  }));
  const arms = Array.from({ length: 3800 }, (_, i) => {
    const r = .032 + .941 * random() ** 1.35;
    const spread = (random() - .5) * (random() + .25);
    return {
      r, angle: Math.PI * (i % 2) - 3.71 * Math.log(r + .12) + spread + (i % 5 === 0 ? 1.2 : 0) - .32,
      height: (random() + random() + random() - 1.5) * (.057 + .17 * Math.exp(-r * 7)),
      speed: .017 + .028 / (r + .38), glow: random() ** 12, phase: phase(),
      color: random() < .15 ? 5 : Math.floor(random() * 5),
    };
  });
  return { sky, arms, sprites };
}

function SpiralGalaxy({ running }: { running: boolean }) {
  const disk = useRef<HTMLDivElement>(null);
  const plane = useRef<HTMLCanvasElement>(null);
  const cloud = useRef<ReturnType<typeof createCloud> | null>(null);
  const elapsed = useRef(0);
  useEffect(() => {
    const canvas = plane.current;
    const galaxy = disk.current;
    const hero = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !hero || !galaxy) return;
    const { sky, arms, sprites } = cloud.current ??= createCloud();
    const style = getComputedStyle(galaxy);
    const tilt = parseFloat(style.getPropertyValue("--tilt"));
    const ratio = parseFloat(style.getPropertyValue("--inclination"));
    const cos = Math.cos(tilt), sin = Math.sin(tilt), incline = Math.sqrt(1 - ratio * ratio);
    let width = 0, height = 0, cx = 0, cy = 0, radius = 0, scale = 1;
    let frame = 0, last = 0, pointerX = 0, pointerY = 0, glow = 0, focus = 0;
    const point = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const rect = canvas.getBoundingClientRect();
      pointerX = event.clientX - rect.left;
      pointerY = event.clientY - rect.top;
      focus = 1;
    };
    const leave = () => { focus = 0; };
    const star = (x: number, y: number, size: number, color: number, alpha: number) => {
      if (x < -size || x > width + size || y < -size || y > height + size) return;
      const near = glow * Math.max(0, 1 - ((x - pointerX) ** 2 + (y - pointerY) ** 2) / 13500);
      const s = size * scale * (1 + near * .52);
      ctx.globalAlpha = Math.min(1, alpha + near * .32);
      if (s < 3.8) {
        ctx.fillStyle = starlight[color];
        const side = Math.max(.5, s * .34);
        ctx.fillRect(x, y, side, side);
        return;
      }
      ctx.drawImage(sprites[color], x - s, y - s, 2 * s, 2 * s);
      if (s < 15) return;
      ctx.fillStyle = "#fff9f2";
      ctx.beginPath();
      ctx.moveTo(x - s, y);
      ctx.lineTo(x - .76, y - .76);
      ctx.lineTo(x, y - s);
      ctx.lineTo(x + .76, y - .76);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x + .76, y + .76);
      ctx.lineTo(x, y + s);
      ctx.lineTo(x - .76, y + .76);
      ctx.fill();
    };
    const draw = () => {
      const t = elapsed.current;
      ctx.clearRect(0, 0, width, height);
      for (const d of sky) {
        const x = (d.x * width + t * (.4 + 3 * d.drift)) % width;
        const size = .55 + d.size * (d.size > .991 ? 23 : d.size > .956 ? 7.7 : 1.8);
        star(x, d.y * height, size, d.color, (.38 + .28 * Math.sin(d.phase + t * (.5 + d.drift))) * Math.min(1, .5 + d.drift));
      }
      for (const d of arms) {
        const angle = d.angle + t * d.speed;
        const y = Math.sin(angle) * d.r;
        const depth = 1 / (1 - .142 * (y * incline + d.height * ratio));
        const u = Math.cos(angle) * d.r * radius * depth;
        const v = (y * ratio - d.height * incline) * radius * depth;
        const size = (.7 + d.glow * (d.glow > .978 ? 19 : 8.8)) * depth;
        const intensity = .44 + .29 * Math.sin(t * (.8 + d.glow) + d.phase);
        star(cx + u * cos - v * sin, cy + v * cos + u * sin, size, d.color, intensity * Math.min(1, (1 - d.r) * 3.2));
      }
      star(cx, cy, radius * .071, 1, .68 + .1 * Math.cos(t * .82));
    };
    const size = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      cx = galaxy.offsetLeft;
      cy = galaxy.offsetTop;
      radius = galaxy.offsetWidth / 2;
      scale = width < 761 || width / height < .86 ? .72 : 1;
      const dpr = Math.min(window.devicePixelRatio, 1.6, 2130 / width, Math.sqrt(2600000 / (width * height)));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      draw();
    };
    const animate = (now: number) => {
      frame = requestAnimationFrame(animate);
      if (last && now - last < 1000 / 30 - 1) return;
      const dt = last ? Math.min((now - last) / 1000, .067) : 0;
      last = now;
      elapsed.current += dt;
      glow += (focus - glow) * (1 - Math.exp(-dt * 5));
      draw();
    };
    const resize = new ResizeObserver(size);
    resize.observe(canvas);
    resize.observe(galaxy);
    if (running) {
      frame = requestAnimationFrame(animate);
      hero.addEventListener("pointermove", point, { passive: true });
      hero.addEventListener("pointerleave", leave);
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      hero.removeEventListener("pointermove", point);
      hero.removeEventListener("pointerleave", leave);
    };
  }, [running]);
  return <>
    <div className="lf-galaxy" ref={disk} aria-hidden="true"><div /></div>
    <canvas ref={plane} aria-hidden="true" />
  </>;
}

const motionKey = "landing.motion.v1";
function motionChoice(value: string | null) {
  return value === "play" ? true : value === "pause" ? false : undefined;
}

// Only an explicit click overrides the browser preference. Off-screen, background
// and sign-in suspensions must never be saved as a user's pause.
export function useLandingMotion() {
  const [choice, setChoice] = useState<boolean>();
  const [systemAllows, setSystemAllows] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncSystem = () => setSystemAllows(!media.matches);
    const syncChoice = (event: StorageEvent) => {
      if (event.key === motionKey || event.key === null) setChoice(motionChoice(event.newValue));
    };
    try { setChoice(motionChoice(localStorage.getItem(motionKey))); } catch { /* Private browsing. */ }
    syncSystem();
    media.addEventListener("change", syncSystem);
    window.addEventListener("storage", syncChoice);
    return () => {
      media.removeEventListener("change", syncSystem);
      window.removeEventListener("storage", syncChoice);
    };
  }, []);
  const enabled = choice ?? systemAllows;
  function toggle() {
    setChoice(!enabled);
    try { localStorage.setItem(motionKey, enabled ? "pause" : "play"); } catch { /* Keep the in-page choice. */ }
  }
  return { enabled, toggle };
}

type StageProps = {
  suspended: boolean; motion: ReturnType<typeof useLandingMotion>;
  onLoginIntent: () => void; onExample: () => void;
};
export function OrbitalStage({ suspended, motion, onLoginIntent, onExample }: StageProps) {
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const hero = section.current;
    if (!hero) return;
    let inView = true;
    const check = () => setVisible(inView && !document.hidden);
    // The sticky navigation masks the last part of the hero. A pixel
    // behind it must not keep the renderer or the typing timer alive.
    const header = hero.closest(".lf-home")?.querySelector(".lf-header");
    let observer: IntersectionObserver;
    const trackVisibleArea = () => {
      observer?.disconnect();
      const inset = Math.ceil(header?.getBoundingClientRect().height ?? 0) + 1;
      observer = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        check();
      }, { rootMargin: "-" + inset + "px 0px 0px 0px" });
      observer.observe(hero);
    };
    const resize = new ResizeObserver(trackVisibleArea);
    if (header) resize.observe(header);
    trackVisibleArea();
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      resize.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  const running = visible && motion.enabled && !suspended;
  const controlLabel = motion.enabled ? "暂停首页动画" : "播放首页动画";
  return (
    <section id="swh-top" className="lf-hero" ref={section} data-swh-panel data-moving={running}>
      <SpiralGalaxy running={running} />
      <div className="lf-intro">
        <p className="lf-label">
          <svg viewBox="0 0 34 24" width="1.85em" height="1.35em" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
            <g transform="rotate(-27 17 12)">
              <ellipse cx="17" cy="12" rx="15" ry="6.3" />
              <ellipse cx="17" cy="12" rx="8" ry="3.3" />
              <circle cx="17" cy="12" r="1.6" fill="currentColor" stroke="none" />
              <circle cx="26" cy="7" r="1.4" fill="currentColor" />
            </g>
          </svg>
          AI 影像创作平台
        </p>
        <h1><span>从一句想法</span><span>到一部短片</span></h1>
        <Typewriter running={running} staticText={!motion.enabled} />
        <div className="lf-actions">
          <button type="submit" form="swh-start" className="lf-action" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录开始创作 <ArrowRight size={19} /></button>
          <button type="button" className="lf-watch" onClick={onExample}><Play size={30} />看制作案例</button>
        </div>
      </div>
      <div className="lf-controls">
        <button type="button" onClick={onExample}><ChevronDown size={18} />探索创作流程</button>
        <button type="button" onClick={motion.toggle} aria-label={controlLabel} title={controlLabel}>
          {motion.enabled ? <Pause size={15} /> : <Play size={15} />}
        </button>
      </div>
    </section>
  );
}

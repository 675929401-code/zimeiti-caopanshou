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

/** The artwork and light paths share a square coordinate system. Keep the
 * moving particles off the text layer, and never intercept a click or swipe. */
function OrbitLight({ running }: { running: boolean }) {
  const plane = useRef<HTMLCanvasElement>(null);
  const time = useRef(0);
  useEffect(() => {
    const canvas = plane.current;
    const hero = canvas?.parentElement;
    const stage = hero?.querySelector<HTMLElement>(".lf-planet");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !stage || !hero) return;
    if (!running) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let width = 0, height = 0, size = 0, left = 0, top = 0;
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio, 1.5, 2300 / Math.max(1, width));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      size = stage.clientWidth;
      left = stage.offsetLeft;
      top = stage.offsetTop;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(hero);
    observer.observe(stage);
    resize();
    let tx = .5, ty = .5, x = tx, y = ty, focus = 0, active = 0;
    const point = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const bounds = hero.getBoundingClientRect();
      tx = (event.clientX - bounds.left) / width;
      ty = (event.clientY - bounds.top) / height;
      active = 1;
    };
    const leave = () => { active = 0; tx = ty = .5; };
    hero.addEventListener("pointermove", point, { passive: true });
    hero.addEventListener("pointerleave", leave);
    let frame = 0, last = 0;
    const tau = 2 * Math.PI;
    const spark = (cx: number, cy: number, radius: number) => {
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      halo.addColorStop(0, "#fff");
      halo.addColorStop(.1, "#fff7deda");
      halo.addColorStop(.35, "#ffba7588");
      halo.addColorStop(1, "#ff905200");
      ctx.fillStyle = halo;
      ctx.fillRect(cx - radius, cy - radius, 2 * radius, 2 * radius);
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx, cy - 1.2);
      ctx.lineTo(cx + radius, cy);
      ctx.lineTo(cx, cy + 1.2);
      ctx.moveTo(cx, cy - radius * .68);
      ctx.lineTo(cx + .85, cy);
      ctx.lineTo(cx, cy + radius * .68);
      ctx.lineTo(cx - .85, cy);
      ctx.fillStyle = "#fffcea";
      ctx.fill();
    };
    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      if (now - last < 1000 / 45) return;
      const dt = Math.min((now - last) / 1000, .06);
      time.current += dt;
      last = now;
      const t = time.current;
      const ease = 1 - Math.exp(-dt * 6);
      x += (tx - x) * ease;
      y += (ty - y) * ease;
      focus += (active - focus) * ease;
      const dx = size * ((x - .5) * .045 + Math.sin(t * .46) * .007);
      const dy = size * ((y - .5) * .042 + Math.cos(t * .59) * .01);
      stage.style.transform = "translate3d(" + dx + "px," + dy + "px,0)";
      ctx.clearRect(0, 0, width, height);
      const dark = document.documentElement.dataset.mode === "dark";
      const ox = left + dx, oy = top + dy;
      const px = width * x, py = height * y;
      const count = Math.min(420, Math.ceil(width * height / 4100));
      for (let i = 1; i <= count; i++) {
        const depth = (i * .73205) % 1;
        let sx = (i * .61803 * width + t * (4 + depth * 13)) % width;
        let sy = (i * .47371 * height + height - t * (3 + 7 * depth) % height) % height;
        const mx = sx - px, my = sy - py;
        const offset = Math.max(0, 1 - (mx * mx + my * my) / 24500);
        sx += mx * offset * focus * .68;
        sy += my * offset * focus * .68;
        if (top > height * .22 ? sy < top + .08 * size : sx < width * .43 && sy > height * .16 && sy < height * .84) continue;
        if ((sx - ox - .53 * size) ** 2 + (sy - oy - .49 * size) ** 2 < .126 * size ** 2) continue;
        ctx.globalAlpha = Math.min(1, .43 + .32 * Math.sin(1.8 * t + i) + offset * focus);
        if (i % 21 === 0) spark(sx, sy, 7 + depth * 7);
        else {
          ctx.fillStyle = dark || i % 3 === 0 ? "#fff4df" : "#b36a39";
          ctx.beginPath();
          ctx.arc(sx, sy, .4 + depth * 1.13, 0, tau);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "lighter";
      // Perspective curves follow the near, visible side of the rings.
      for (let i = 0; i < 76; i++) {
        const u = (i * .618 + t * (.074 + .024 * (i % 5))) % 1;
        const band = ((i * .38197) % 1 - .5) * .113;
        const pathY = (p: number) => .729 - .299 * p - .214 * p * p + band;
        const cx = ox + size * u, cy = oy + size * pathY(u);
        ctx.globalAlpha = Math.min(1, 7 * u, 7 - u * 7);
        const tail = i % 14 === 0 ? .135 : .009;
        const trail = ctx.createLinearGradient(cx - size * tail, cy, cx, cy);
        trail.addColorStop(0, "#f7995300");
        trail.addColorStop(1, i % 14 === 0 ? "#ffdaa9" : "#ffdfa979");
        ctx.strokeStyle = trail;
        ctx.lineWidth = i % 14 === 0 ? 1.8 : .85;
        ctx.beginPath();
        ctx.moveTo(cx - size * tail, oy + size * pathY(u - tail));
        ctx.quadraticCurveTo(cx - .5 * size * tail, cy + size * tail * (.1495 + .214 * u), cx, cy);
        ctx.stroke();
        if (i % 14 === 0) spark(cx, cy, size * .021);
      }
      ctx.globalAlpha = .6 + .25 * Math.cos(t * 2);
      spark(ox + .296 * size, oy + .209 * size, size * .08);
      if (focus > .01) {
        ctx.globalAlpha = focus * .8;
        const u = Math.max(.06, Math.min(.98, (px - ox) / size));
        spark(ox + u * size, oy + size * (.729 - .299 * u - .214 * u * u), size * .055);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };
    frame = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      hero.removeEventListener("pointermove", point);
      hero.removeEventListener("pointerleave", leave);
      stage.style.removeProperty("transform");
    };
  }, [running]);

  return <canvas ref={plane} aria-hidden="true" />;
}

type StageProps = { suspended: boolean; onLoginIntent: () => void; onExample: () => void };
export function OrbitalStage({ suspended, onLoginIntent, onExample }: StageProps) {
  const section = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState<boolean>();
  useEffect(() => {
    const hero = section.current;
    if (!hero) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const preference = () => setPaused(motion.matches);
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
    preference();
    check();
    document.addEventListener("visibilitychange", check);
    motion.addEventListener("change", preference);
    return () => {
      resize.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", check);
      motion.removeEventListener("change", preference);
    };
  }, []);
  const running = visible && paused === false && !suspended;
  return (
    <section id="swh-top" className="lf-hero" ref={section} data-swh-panel data-moving={running}>
      <div className="lf-planet" aria-hidden="true" />
      <OrbitLight running={running} />
      <div className="lf-intro">
        <p className="lf-label"><i aria-hidden="true" />AI 影像创作平台</p>
        <h1><span>从一句想法</span><span>到一部短片</span></h1>
        <Typewriter running={running} staticText={!!paused} />
        <div className="lf-actions">
          <button type="submit" form="swh-start" className="lf-action" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录开始创作 <ArrowRight size={19} /></button>
          <button type="button" className="lf-watch" onClick={onExample}><Play size={30} />看制作案例</button>
        </div>
      </div>
      <div className="lf-controls">
        <button type="button" onClick={onExample}><ChevronDown size={18} />探索创作流程</button>
        <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? "播放首屏动画" : "暂停首屏动画"} title={paused ? "播放首屏动画" : "暂停首屏动画"}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
    </section>
  );
}

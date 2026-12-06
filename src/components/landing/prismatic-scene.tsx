"use client";

import { useEffect, useRef } from "react";

const WIDTH = 1360;
const HEIGHT = 690;
const METEOR_LENGTH = 1200;
const COLUMN_COUNT = 26;
const ROW_COUNT = 13;
const ATTRACTION_RADIUS = 215;

type Point = { x: number; y: number };
type Particle = {
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  heat: number;
};

function createParticles() {
  return Array.from({ length: COLUMN_COUNT * ROW_COUNT }, (_, index): Particle => {
    const row = Math.floor(index / COLUMN_COUNT);
    const column = index % COLUMN_COUNT;
    const homeX = 28 + column * (WIDTH - 56) / (COLUMN_COUNT - 1);
    const homeY = 23 + row * (HEIGHT - 46) / (ROW_COUNT - 1);
    return { homeX, homeY, x: homeX, y: homeY, vx: 0, vy: 0, size: .91 + (index % 7 === 0 ? .22 : 0), heat: 0 };
  });
}

function drawParticle(context: CanvasRenderingContext2D, particle: Particle, opacity: number, drift: number, dark: boolean) {
  const { x, y, size, heat } = particle;
  context.fillStyle = dark ? "#ddcbfa" : "#7758ac";
  context.globalAlpha = opacity * (.19 + heat * .61);
  context.beginPath();
  context.arc(x, y + drift, size + heat * 1.28, 0, Math.PI * 2);
  context.fill();
}

function advanceParticles(particles: Particle[], pointer: Point, strength: number, drift: number, seconds: number) {
  const damping = Math.exp(-19 * seconds);
  let moving = false;
  for (const particle of particles) {
    const dx = pointer.x - particle.homeX;
    const dy = pointer.y - particle.homeY - drift;
    const distance = Math.hypot(dx, dy);
    const falloff = strength * Math.max(0, 1 - distance / ATTRACTION_RADIUS);
    const pull = Math.sqrt(falloff) * .6;
    const goalX = particle.homeX + dx * pull;
    const goalY = particle.homeY + dy * pull;
    particle.vx = (particle.vx + (goalX - particle.x) * 178 * seconds) * damping;
    particle.vy = (particle.vy + (goalY - particle.y) * 178 * seconds) * damping;
    particle.x += particle.vx * seconds;
    particle.y += particle.vy * seconds;
    particle.heat += (falloff - particle.heat) * Math.min(1, 13 * seconds);
    if (Math.hypot(goalX - particle.x, goalY - particle.y) > .12 ||
        Math.hypot(particle.vx, particle.vy) > .65 || Math.abs(falloff - particle.heat) > .004) {
      moving = true;
      continue;
    }
    Object.assign(particle, { x: goalX, y: goalY, vx: 0, vy: 0, heat: falloff });
  }
  return moving;
}

function drawField(
  context: CanvasRenderingContext2D,
  pointer: Point,
  strength: number,
  meteor: number,
  dark: boolean,
  depth: number,
  particles: Particle[],
) {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  const drift = depth * -105;
  const opacity = 1 - depth * 0.45;
  context.save();
  context.translate(0, drift);
  context.globalAlpha = opacity;
  const orbit = context.createLinearGradient(0, 60, WIDTH, HEIGHT);
  orbit.addColorStop(0, dark ? "#b29ce5b0" : "#a096d993");
  orbit.addColorStop(0.27, dark ? "#8e7dcb50" : "#b9abeb65");
  orbit.addColorStop(0.51, dark ? "#aba0de15" : "#aa97df1e");
  orbit.addColorStop(0.73, dark ? "#cdb4ed80" : "#c1a1d873");
  orbit.addColorStop(1, dark ? "#d29acfa0" : "#c5acd48f");
  context.strokeStyle = orbit;

  context.lineWidth = 1.15;
  context.beginPath();
  context.moveTo(-90, 453);
  context.bezierCurveTo(226, 12, 717, 12, 1450, 454);
  context.stroke();

  context.lineWidth = 0.8;
  context.beginPath();
  context.moveTo(-60, 540);
  context.bezierCurveTo(367, 817, 1025, 290, 1440, 146);
  context.stroke();

  context.globalAlpha = opacity * 0.57;
  context.beginPath();
  context.moveTo(-120, 220);
  context.bezierCurveTo(300, 687, 851, 688, 1490, 423);
  context.stroke();
  context.restore();

  for (const particle of particles) drawParticle(context, particle, opacity, drift * .65, dark);
  context.globalAlpha = 1;

  if (strength > 0.01) {
    const light = context.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 128);
    const intensity = strength * (dark ? 0.14 : 0.085) * opacity;
    light.addColorStop(0, "rgba(165, 121, 220, " + intensity + ")");
    light.addColorStop(1, "rgba(165, 121, 220, 0)");
    context.fillStyle = light;
    context.fillRect(pointer.x - 128, pointer.y - 128, 256, 256);
  }

  if (meteor >= 0 && meteor < 1) {
    const x = 1194 - 611 * meteor;
    const y = 63 + 164 * meteor + depth * 85;
    const tail = context.createLinearGradient(x, y, x + 176, y - 46);
    tail.addColorStop(0, dark ? "#fff6ff" : "#8062c8");
    tail.addColorStop(0.16, dark ? "#e6c7fd" : "#a489dd");
    tail.addColorStop(0.55, "#d7a4dc8c");
    tail.addColorStop(1, "#d7a4dc00");
    context.save();
    context.globalAlpha = Math.sin(meteor * Math.PI) * 0.85 * opacity;
    context.strokeStyle = tail;
    context.lineWidth = 2;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 176, y - 46);
    context.stroke();
    context.restore();
  }
}

export function PrismaticScene({ paused }: { paused: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const stage = canvas?.closest<HTMLElement>(".soft-white-home");
    if (!canvas || !context || !stage) return;

    const motion = window.matchMedia("(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
    const pointer = { x: WIDTH / 2, y: HEIGHT / 2 };
    const target = { ...pointer };
    let strength = 0;
    let depth = 0;
    let hovering = false;
    let visible = false;
    let dark = document.documentElement.dataset.mode === "dark";
    let frame = 0;
    let timer = 0;
    let meteorStart: number | null = null;
    let lastTick = 0;
    let particles = createParticles();

    const canAnimate = () => motion.matches && visible && !document.hidden && !paused;
    const paint = (meteor = -1) => {
      drawField(context, pointer, strength, meteor, dark, depth, particles);
      stage.style.setProperty("--swh-reel-x", String((pointer.x / WIDTH - 0.5) * strength));
      stage.style.setProperty("--swh-reel-y", String((pointer.y / HEIGHT - 0.5) * strength));
    };
    const requestFrame = () => {
      if (!frame && canAnimate()) frame = requestAnimationFrame(tick);
    };

    function scheduleMeteor(delay: number) {
      if (timer || meteorStart !== null || !canAnimate()) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (canAnimate()) {
          meteorStart = performance.now();
          requestFrame();
        }
      }, delay);
    }

    function tick(now: number) {
      frame = 0;
      if (!canAnimate()) return;
      const destination = hovering ? 1 : 0;
      pointer.x += (target.x - pointer.x) * 0.18;
      pointer.y += (target.y - pointer.y) * 0.18;
      strength += (destination - strength) * 0.16;
      const settling = Math.hypot(target.x - pointer.x, target.y - pointer.y) > 0.45
        || Math.abs(destination - strength) > 0.006;
      if (!settling) {
        Object.assign(pointer, target);
        strength = destination;
      }

      const progress = meteorStart === null ? -1 : (now - meteorStart) / METEOR_LENGTH;
      const seconds = lastTick ? Math.min((now - lastTick) / 1000, 1 / 30) : 1 / 60;
      lastTick = now;
      const fieldMoving = advanceParticles(particles, pointer, strength, -depth * 68.25, seconds);
      paint(progress);
      if (progress >= 1) {
        meteorStart = null;
        scheduleMeteor(9800);
      }
      if (settling || fieldMoving || meteorStart !== null) requestFrame();
      else lastTick = 0;
    }

    function syncMotion() {
      readScroll();
      if (canAnimate()) {
        requestFrame();
        scheduleMeteor(1950);
        return;
      }
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      frame = 0;
      timer = 0;
      meteorStart = null;
      strength = 0;
      hovering = false;
      lastTick = 0;
      particles = createParticles();
      paint();
    }

    const readScroll = () => {
      const top = Math.max(0, stage.scrollTop);
      depth = motion.matches ? top / (top + 720) : 0;
    };
    const scroll = () => {
      readScroll();
      requestFrame();
    };
    const leave = () => {
      hovering = false;
      requestFrame();
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !canAnimate()) return;
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height || event.clientY < bounds.top) {
        leave();
        return;
      }
      target.x = Math.max(0, Math.min(WIDTH, (event.clientX - bounds.left) / bounds.width * WIDTH));
      target.y = Math.max(0, Math.min(HEIGHT, (event.clientY - bounds.top) / bounds.height * HEIGHT));
      hovering = true;
      requestFrame();
    };
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const resolution = Math.min(window.devicePixelRatio || 1, 1.45);
      canvas.width = Math.round(width * resolution);
      canvas.height = Math.round(height * resolution);
      context.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
      paint();
    };

    const dimensions = new ResizeObserver(resize);
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncMotion();
    }, { threshold: 0.08 });
    const theme = new MutationObserver(() => {
      dark = document.documentElement.dataset.mode === "dark";
      paint();
    });
    dimensions.observe(canvas);
    viewport.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mode"] });
    readScroll();
    resize();
    stage.addEventListener("scroll", scroll, { passive: true });
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", leave);
    stage.addEventListener("pointercancel", leave);
    document.addEventListener("visibilitychange", syncMotion);
    motion.addEventListener("change", syncMotion);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      dimensions.disconnect();
      viewport.disconnect();
      theme.disconnect();
      stage.removeEventListener("scroll", scroll);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", leave);
      stage.removeEventListener("pointercancel", leave);
      document.removeEventListener("visibilitychange", syncMotion);
      motion.removeEventListener("change", syncMotion);
    };
  }, [paused]);

  return (
    <div className="swh-spatial-scene" data-testid="swh-content-factory" data-particle-style="magnetic-dot-grid" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}

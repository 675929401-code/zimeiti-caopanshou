import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, ChevronDown, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { caseRoot } from "./landing-cases";

const lightPath = "M4 26 C224 -1 407 37 591 21 S885 6 996 19";
const motionKey = "landing.motion.v1";
function motionChoice(value: string | null) {
  return value === "play" ? true : value === "pause" ? false : undefined;
}

// Only an explicit click overrides the browser preference. Off-screen, background
// and sign-in suspensions must never be saved as a user's pause.
export function useLandingMotion() {
  const [choice, setChoice] = useState<boolean>();
  const [systemAllows, setSystemAllows] = useState(false);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    setReady(true);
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
  return { enabled, ready, toggle };
}

type StageProps = {
  suspended: boolean; motion: ReturnType<typeof useLandingMotion>;
  onLoginIntent: () => void; onExample: () => void;
};
// The opening is decorative and does not block the header or login.
function StoryOpening({ finish }: { finish: () => void }) {
  return (
    <div className="lf-opening" aria-hidden="true"
      onAnimationStart={event => { if (event.target === event.currentTarget) finish(); }}>
      <div className="lf-sentence">
        <span>碗里有粮，<em>怎么还盯着我的肉？</em></span>
      </div>
      <div className="lf-film">
        {[1, 2, 3, 4].map(frame => (
          <span key={frame} style={{ backgroundImage: "url(" + caseRoot + "/bowl.webp)" }}>
            <small>0{frame}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

// The curves share a travelling wave, with the outer lines slightly out of
// phase. Static SVG paths remain available without CSS path interpolation.
const strands = Array.from({ length: 23 }, (_, i) => {
  const layer = (i - 11) / 11;
  const curve = (step: number) => {
    const angle = step * Math.PI / 4 + layer * .6;
    const offset = (phase: number, amplitude: number) => Math.round(Math.sin(angle + phase) * amplitude);
    return `M -40 ${66 + i * 6 + offset(0, 36)}`
      + ` C ${284 + offset(1, 72)} ${381 - i * 13 + offset(-1, 50)},`
      + ` ${492 + offset(0, 56)} ${50 + i * 8 + offset(-2, 70)},`
      + ` ${724 + offset(-1, 95)} ${161 + i + offset(-3, 48)}`
      + ` S ${1168 + offset(-2, 68)} ${342 - i * 16 + offset(-4, 58)},`
      + ` 1480 ${54 + i * 7 + offset(-5, 39)}`;
  };
  const style = Object.fromEntries(Array.from({ length: 8 }, (_, step) =>
    ["--bend-" + step, 'path("' + curve(step) + '")'],
  )) as CSSProperties;
  return { path: curve(0), style };
});

function SoundRibbon() {
  return (
    <svg className="lf-ribbon" aria-hidden="true" viewBox="0 0 1440 300" preserveAspectRatio="none" fill="none">
      <defs>
        <linearGradient id="lf-spectrum">
          <stop stopColor="#286dff" />
          <stop offset=".36" stopColor="#774bfa" />
          <stop offset=".72" stopColor="#d840aa" />
          <stop offset="1" stopColor="#fb6e60" />
        </linearGradient>
      </defs>
      <g stroke="url(#lf-spectrum)" strokeWidth=".85">
        {strands.map(({ path, style }, i) => <path key={i} d={path} style={style} />)}
      </g>
    </svg>
  );
}

export function OrbitalStage({ suspended, motion, onLoginIntent, onExample }: StageProps) {
  const section = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState<"intro" | "reveal" | "still">("intro");
  const [replay, setReplay] = useState(0);
  const opening = phase === "intro" && !suspended && (!motion.ready || motion.enabled);
  const controlLabel = motion.enabled ? "暂停首页动画" : "播放首页动画";

  useEffect(() => {
    if (!motion.ready || phase === "still") return;
    const home = section.current?.closest(".lf-home");
    const finish = () => setPhase("still");
    if (!motion.enabled || suspended || !home || home.scrollTop > 2) {
      finish();
      return;
    }
    // Native scroll, wheel navigation, touch, anchors and keyboard use the same exit.
    home.addEventListener("scroll", finish, { once: true });
    // Also finish if browser extensions or system styles suppress animation events.
    const timer = window.setTimeout(finish, phase === "intro" ? 3800 : 2100);
    return () => {
      home.removeEventListener("scroll", finish);
      window.clearTimeout(timer);
    };
  }, [motion.ready, motion.enabled, phase, suspended]);

  return (
    <section id="swh-top" className="lf-hero" ref={section} data-swh-panel
      data-phase={opening ? "intro" : motion.enabled && !suspended ? phase : "still"}>
      <SoundRibbon />
      {(opening || (phase === "reveal" && motion.enabled && !suspended)) && <StoryOpening key={replay} finish={() => setPhase("reveal")} />}
      <div className="lf-intro">
        <p className="lf-signature">
          <svg width="32" height="26" viewBox="0 0 32 26" aria-hidden="true" fill="none" stroke="url(#lf-spectrum)" strokeWidth="3" strokeLinecap="round">
            <path d="M3 11v4m6-9v14m7-18v22m7-17v12m6-9v6" />
          </svg>
          AI 影像创作平台
        </p>
        <h1>从一句口播<span className="lf-comma">，</span><span className="lf-highlight">到一条短片</span>
          <svg className="lf-trace" viewBox="0 0 1000 46" preserveAspectRatio="none" aria-hidden="true" fill="none">
            <path d={lightPath} pathLength="1" stroke="url(#lf-spectrum)" />
            <path d={lightPath} pathLength="1" stroke="white" />
          </svg>
        </h1>
        <p className="lf-subtitle">说出你的想法，或上传一张商品图。<span>智能体帮你写脚本、排分镜、做视频。</span></p>
        <div className="lf-actions">
          <button type="submit" form="swh-start" className="lf-action" onPointerEnter={onLoginIntent} onFocus={onLoginIntent}>登录开始创作 <ArrowRight size={19} /></button>
          <button type="button" className="lf-watch" onClick={onExample}><Play size={17} fill="currentColor" />看创作案例</button>
        </div>
      </div>
      <div className="lf-controls">
        <button type="button" className="lf-explore" onClick={onExample}>探索带货案例 <ChevronDown size={17} /></button>
        {motion.enabled && <button type="button" onClick={() => {
          // Replay may be clicked while the previous film is still fading out.
          if (!opening) setReplay(count => count + 1);
          setPhase(opening ? "still" : "intro");
        }}>
          {opening ? <>跳过开场 <SkipForward size={15} /></> : <><RotateCcw size={15} />重播开场</>}
        </button>}
        <button type="button" onClick={motion.toggle} aria-label={controlLabel} title={controlLabel}>
          {motion.enabled ? <Pause size={15} /> : <Play size={15} />}
        </button>
      </div>
    </section>
  );
}

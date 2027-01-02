"use client";

import { ArrowDown, ArrowRight, Check, Copy, Expand, Film, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { landingStories, type LandingStoryId } from "@/lib/landing-example";
import { caseRoot, commerceCases, storyboards, type Beat } from "./landing-cases";
import s from "./landing-cases.module.css";

type PreviewImage = { src: string; title: string; note?: string };

function ImagePreview({ image, close }: { image: PreviewImage; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const home = node.closest<HTMLElement>(".lf-home");
    const previous = home?.style.overflowY;
    if (home) home.style.overflowY = "hidden";
    return () => {
      if (home) home.style.overflowY = previous ?? "";
      node.close();
    };
  }, []);

  return (
    <dialog className={s.dialog} ref={dialog} aria-label={image.title} onCancel={close}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div>
        <div className={s.meta}>{image.title}
          <button type="button" className={s.action} onClick={close}>关闭 <X size={18} /></button>
        </div>
        <img src={image.src} alt={image.title} />
        {image.note && <div className={s.note}>{image.note}</div>}
      </div>
    </dialog>
  );
}

type PreviewOptions = { animate: boolean; suspended: boolean };
const defaultVolume = 0.35;

// Each case has a keyed player. Never carry audio consent or a pending seek to a different clip.
function useCasePlayer(beats: readonly Beat[], { animate, suspended }: PreviewOptions, cuts?: readonly number[]) {
  const video = useRef<HTMLVideoElement>(null);
  const pausedByUser = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const pending = useRef<number | null>(null);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState(false);
  const [image, setImage] = useState<PreviewImage | null>(null);
  const product = !cuts;
  const label = product ? "带货原片" : "宠物动画";
  const blocked = !!image || suspended;

  useLayoutEffect(() => {
    const player = video.current;
    if (player && product) player.volume = defaultVolume;
  }, [product, error]);

  useEffect(() => {
    const player = video.current;
    if (!player || error) return;
    let visible = false;
    function syncPlayback() {
      if (!player) return;
      if (!visible || blocked || document.hidden || player.closest(".lf-home")?.querySelector("dialog[open]")) {
        player.pause();
        player.muted = true;
      } else if (animate && player.paused && !pausedByUser.current) {
        // Re-entering the section must never produce sound without a fresh click.
        player.muted = true;
        void player.play().catch(() => {});
      }
    }
    // Two thresholds prevent start/stop chatter near the viewport boundary.
    const observer = new IntersectionObserver(([entry]) => {
      const inView = entry.isIntersecting && entry.intersectionRatio >= (visible ? .3 : .55);
      if (inView === visible) return;
      visible = inView;
      syncPlayback();
    }, { threshold: [.3, .55] });
    observer.observe(player);
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      player.pause();
      player.muted = true;
    };
  }, [error, animate, blocked]);

  function syncShot(node: HTMLVideoElement) {
    if (pending.current !== null) return;
    const time = node.currentTime;
    if (!cuts) {
      setActive(beats.findIndex(([point]) => Math.abs(point - time) < 0.47));
      return;
    }
    // Follow the actual edit points, even on seeks, stalls and loop wraparound.
    setActive(cuts.reduce((last, start, i) => time >= start ? i : last, 0));
  }

  function seek(index: number) {
    const node = video.current;
    if (!node || error) return;
    setActive(index);
    const time = beats[index][0];
    if (node.readyState >= 1) {
      node.currentTime = time;
    } else {
      pending.current = time;
      node.preload = "auto";
      if (node.networkState !== node.NETWORK_LOADING) node.load();
    }
  }

  function player(id: string, title: string, poster: string) {
    const base = caseRoot + "/" + id;
    const url = base + (product ? ".mp4" : "-silent.mp4");
    return error
      ? <button type="button" className={s.retry} onClick={() => { pending.current = null; setMuted(true); setError(false); }}>视频加载失败，点击重试</button>
      : <video muted={muted} loop={animate} playsInline disablePictureInPicture controlsList="nofullscreen noremoteplayback" ref={video} preload="none" aria-label={title + "视频"}
          src={url} poster={caseRoot + "/" + poster + ".webp"}
          onError={() => { setPlaying(false); setError(true); }}
          onVolumeChange={({ currentTarget }) => setMuted(currentTarget.muted || currentTarget.volume === 0)}
          onLoadedMetadata={({ currentTarget }) => {
            if (pending.current !== null) {
              currentTarget.currentTime = pending.current;
              pending.current = null;
            }
            syncShot(currentTarget);
          }}
          onPause={() => setPlaying(false)}
          onPlay={({ currentTarget }) => {
            setPlaying(true);
            currentTarget.closest(".lf-home")?.querySelectorAll("video").forEach(other => {
              if (other !== currentTarget) other.pause();
            });
            syncShot(currentTarget);
          }}
          onSeeked={({ currentTarget }) => syncShot(currentTarget)}
          onTimeUpdate={({ currentTarget }) => syncShot(currentTarget)} />;
  }

  function enlarge(item: PreviewImage) {
    video.current?.pause();
    setImage(item);
  }

  function toggleAudio() {
    const node = video.current;
    if (!node) return;
    const enable = node.muted || !node.volume;
    if (!node.volume) node.volume = defaultVolume;
    node.muted = !enable;
    if (enable && node.paused) {
      pausedByUser.current = false;
      void node.play().catch(() => { node.muted = true; });
    }
  }

  function togglePlay() {
    const node = video.current;
    if (!node) return;
    pausedByUser.current = !node.paused;
    if (node.paused) void node.play().catch(() => {});
    else node.pause();
  }

  const playLabel = (playing ? "暂停" : "播放") + label;
  const tools = !error && (product ? (
    <>
      <button type="button" className={s.inlinePlayback} aria-label={playLabel} onClick={togglePlay}>
        {!playing && <Play size={22} fill="currentColor" aria-hidden="true" />}
      </button>
      <button type="button" className={s.sound} aria-label={(muted ? "开启" : "关闭") + "原片声音"} onClick={toggleAudio}>
        {muted ? <VolumeX size={19} aria-hidden="true" /> : <Volume2 size={19} aria-hidden="true" />}
      </button>
    </>
  ) : (
    <div className={s.storyTools}>
      <button type="button" aria-label={playLabel} onClick={togglePlay}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
        {playing ? "暂停" : "播放"}
      </button>
    </div>
  ));
  const modal = image && <ImagePreview image={image} close={() => setImage(null)} />;
  return { active, seek, player, enlarge, tools, modal };
}

function Heading({ label, title, id, children }: {
  label: string; title: ReactNode; id: string; children: ReactNode;
}) {
  return (
    <div className={s.heading}>
      <div><div className={s.tag} data-rise="label">{label}</div><h2 id={id}>{title}</h2></div>
      <div data-rise="copy" className={s.tabs} role="group" aria-label={label}>{children}</div>
    </div>
  );
}

type StoryActions = { animate: boolean; suspended: boolean; onStartExample: (id: LandingStoryId) => void; onNext: () => void };

export function ProjectPreview(props: StoryActions) {
  const [id, select] = useState<LandingStoryId>("bowl");
  return (
    <section className={"lf-panel lf-project " + s.panel} id="swh-project" data-swh-panel aria-labelledby="lf-story">
      <div className={"lf-wrap " + s.wrap} id="swh-modules">
        <Heading label="宠物动画 · 从分镜到成片" title={<><span className="lf-clause">一句口播，</span><span className="lf-clause lf-color">怎么拍出戏？</span></>} id="lf-story">
          {(Object.keys(landingStories) as LandingStoryId[]).map(key =>
            <button type="button" key={key} aria-pressed={id === key} onClick={() => select(key)}>
              {landingStories[key].title}
            </button>)}
        </Heading>
        <Story key={id} id={id} {...props} />
      </div>
    </section>
  );
}

function Story({ id, animate, suspended, onStartExample, onNext }: StoryActions & { id: LandingStoryId }) {
  const { title, copy } = landingStories[id];
  const { beats, cuts, note } = storyboards[id];
  const { active, seek, player, enlarge, modal, tools } = useCasePlayer(beats, { animate, suspended }, cuts);
  return (
    <>
      <div className={s.lead} data-rise="copy"><b>原始口播</b><span>{copy}</span></div>
      <div className={s.pair}>
        <div data-rise="frame">
          <div className={s.meta}>四格分镜<small>{animate ? "分镜随成片同步 · 点击定位" : "点击分镜定位视频"}</small>
            <button type="button" className={s.action}
              onClick={() => enlarge({ src: caseRoot + "/" + id + "-full.webp", title: title + " · 四格分镜", note })}>
              放大原图 <Expand size={16} />
            </button>
          </div>
          <div className={s.board} data-case={id}>
            {beats.map(([time, name], index) =>
              <button type="button" key={name} aria-pressed={active === index} onClick={() => seek(index)}
                aria-label={name + "，定位到 " + time.toFixed(2) + " 秒"}
                style={{ backgroundImage: "url(" + caseRoot + "/" + id + ".webp)" }}>
                <span>0{index + 1}</span>
              </button>)}
          </div>
        </div>
        <div data-rise="aside">
          <div className={s.meta}>生成视频<small>10 秒　·　16:9</small>{tools}</div>
          <div className={s.screen}>{player(id, title, id + "-poster")}</div>
        </div>
      </div>
      <div className={s.times} data-rise="last">
        {beats.map(([time, name, detail], index) =>
          <button type="button" key={name} aria-pressed={active === index} onClick={() => seek(index)}>
            <strong><span>{time.toFixed(2)} 秒</span>{name}</strong><span>{detail}</span>
          </button>)}
      </div>
      <div className={s.extras} data-rise="last">
        <span>{id === "bowl" ? "看它的前爪，从抱紧饭碗到松开爪子，笑点就藏在这两个动作里。" : "从飞奔到轻手轻脚，再到挤进拖鞋之间，节奏跟着它的心思走。"} </span>
        <button type="button" className={s.action} onClick={() => onStartExample(id)}>用案例开始排版</button>
        <button type="button" className={s.action} onClick={onNext}>看看创作智能体 <ArrowDown size={16} /></button>
      </div>
      {modal}
    </>
  );
}

type StartCommerce = PreviewOptions & { onCreate: () => void };

export function LandingIndustryScripts({ onCreate, animate, suspended }: StartCommerce) {
  const [selected, select] = useState(0);
  const item = commerceCases[selected];
  return (
    <section className={"lf-panel lf-cases " + s.panel} id="swh-industry-scripts" data-swh-panel aria-labelledby="swh-industry-title">
      <div className={"lf-wrap " + s.wrap} id="swh-value">
        <div className={s.commerceIntro}>
          <div>
            <div className={s.tag} data-rise="label">AI 带货创作</div>
            <h2 id="swh-industry-title"><span className="lf-clause">有好货，没人出镜？</span><br /><span className="lf-clause lf-color">有卖点，不知道怎么讲？</span></h2>
          </div>
          <div className={s.caseMenu} data-rise="copy">
            <div className={s.caseBar}>
              <strong><Film size={19} aria-hidden="true" />切换视频案例</strong>
              <button type="button" className={s.action} onClick={onCreate}>去做带货视频 <ArrowRight size={17} /></button>
            </div>
            <div className={s.choices} role="group" aria-label="带货案例">
              {commerceCases.map(({ id, name, poster }, index) =>
                <button key={id} type="button" aria-pressed={selected === index} aria-controls="commerce-demo"
                  onClick={() => select(index)}
                  onKeyDown={event => {
                    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    const count = commerceCases.length;
                    const next = (index + (event.key === "ArrowRight" ? 1 : -1) + count) % count;
                    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus({ preventScroll: true });
                    select(next);
                  }}>
                  <span aria-hidden="true" style={{ backgroundImage: `url(${caseRoot}/${id}-s${poster}.webp)` }} />
                  {name}
                  <Check size={17} strokeWidth={3} aria-hidden="true" />
                </button>)}
            </div>
            <p>给 AI 商品图和卖点，选人物讲解或不露脸，15 秒拍出商品的看点。</p>
          </div>
        </div>
        <Product key={item.id} item={item} animate={animate} suspended={suspended} />
      </div>
    </section>
  );
}

function Product({ item, animate, suspended }: PreviewOptions & { item: (typeof commerceCases)[number] }) {
  const { id, name, imageCount, beats, hook, poster } = item;
  const [closeup, setCloseup] = useState(false);
  // Keep file IDs stable, but number the selected images in upload order.
  const refs = Array.from({ length: imageCount }, (_, i) => i + 1)
    .filter(number => !closeup || number !== item.person);
  const prompt = (closeup ? item.closeup : item.prompt)
    .replace(/@图片(\d+)/gu, (_, n) => "@图片" + (refs.indexOf(Number(n)) + 1));
  const { active, seek, player, tools, enlarge, modal } = useCasePlayer(beats, { animate, suspended });
  const [copyStatus, setCopyStatus] = useState<{ prompt: string; label: string } | null>(null);
  const promptBody = useRef<HTMLDivElement>(null);
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus({ prompt, label: "已复制全文" });
    } catch {
      if (!promptBody.current || promptBody.current.textContent !== prompt) return;
      const selection = window.getSelection();
      if (selection) selection.selectAllChildren(promptBody.current);
      setCopyStatus({ prompt, label: selection ? "已选中，请手动复制" : "请手动复制" });
    }
  }
  return (
    <div id="commerce-demo" className={s.shop}>
      <div className={s.film} data-rise="frame">
        <div className={s.vertical}>
          {player(id, name + "参考原片", id + "-s" + poster)}
          {tools}
        </div>
        <div className={s.strip}>
          <div className={s.meta}>原片分镜<small>点击定位</small></div>
          {beats.map(([time, label], index) =>
            <button type="button" key={label} aria-pressed={active === index} onClick={() => seek(index)}>
              <img alt="" loading="lazy" width={90} height={160} src={caseRoot + "/" + id + "-s" + index + ".webp"} />
              <strong><span>{time.toFixed(1)} 秒</span>{label}</strong>
            </button>)}
        </div>
      </div>
      <div className={s.copy} data-rise="aside">
        <h3 aria-live="polite">{hook}</h3>
        <div className={s.spec}>{closeup && id === "mint" ? "只拍手和随身包。镜头跟着开盖、取片、合盖三个动作走，用一声咔嗒结束。" : item.idea}</div>
        <div className={s.block}>
          <div className={s.meta}>参考素材
            <small>{refs.length} 张图片{prompt.includes("@音频") && " · 1 条音色参考"}　点击放大</small>
          </div>
          <div className={s.refs}>
            {refs.map((number, i) => {
              const base = caseRoot + "/" + id + "-" + number;
              const label = "@图片" + (i + 1);
              return <button key={base} type="button"
                onClick={() => enlarge({ src: base + ".webp", title: name + " · " + label })}>
                <img alt="" loading="lazy" width={100} height={100} src={base + "-thumb.webp"} />{label}
              </button>;
            })}
          </div>
        </div>
        <div className={s.block}>
          <div className={s.meta}>
            <div className={s.modes} role="group" aria-label="切换改编提示词">
              <strong>改编提示词</strong>
              {["人物讲解", "不露脸"].map((mode, i) =>
                <button key={mode} type="button" aria-pressed={closeup === Boolean(i)}
                  onClick={() => { setCloseup(Boolean(i)); setCopyStatus(null); }}>{mode}</button>)}
            </div>
            <button type="button" className={s.action} onClick={copyPrompt} aria-live="polite">
              <Copy size={16} />{copyStatus?.prompt === prompt ? copyStatus.label : "复制全文"}
            </button>
          </div>
          <div ref={promptBody} className={s.prompt}>
            {prompt.split(/(@(?:图片|音频)\d+|\d+–\d+秒)/u).map((part, i) => {
              if (part.startsWith("@")) return <b key={i}>{part}</b>;
              if (/^\d+–\d+秒$/u.test(part)) return <strong key={i}><br />{part}</strong>;
              return part;
            })}
          </div>
          <div className={s.note}>左侧为参考原片，右侧为改编方案。复制提示词后，可在带货创作中替换成自己的素材。</div>
        </div>
      </div>
      {modal}
    </div>
  );
}
